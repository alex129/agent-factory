import type { RoundFinding } from '../review-consolidate/model.ts';
import { openDoubts, RUNS } from '../run-state/record.ts';
import { halt } from './blocks.ts';
import { finalRunOfRound } from './final-run.ts';
import { accountedIds, type Fix, fixListIds, fixRound } from './fix.ts';
import { fixNumber } from './fix-numbers.ts';
import { has, metrics } from './io.ts';
import { panelRound } from './panel.ts';
import { roundFindings } from './panel-scope.ts';
import { once, register } from './run-record.ts';
import { Stop } from './signals.ts';
import type { Run, State } from './types.ts';
import { describeVerdict, verdictOf } from './verdicts.ts';

type Reviewed = { round: number; verdict: string; findings: RoundFinding[]; listPath: string };

type Step = { end: string } | { snapshot: string };

const fixList = (name: string) => `${RUNS}/fixlist_${name}.md`;

function stalled(run: Run, round: number): boolean {
	const critical = (number: number) => Number(metrics(run).match(new RegExp(`^round ${number} findings critical=(\\d+)`, 'm'))?.[1] ?? 0);
	let count = 0;
	for (let number = 2; number <= round; number += 1) {
		if (verdictOf(run, 'none', number) === 'APPROVED' || critical(number) < critical(number - 1)) count = 0;
		else count += 1;
		if (count >= 2 && number < round && has(run, fixList(`r${number}`))) count = 0;
	}
	return count >= 2;
}

const approvedEnd = (run: Run) => (openDoubts(metrics(run)).length > 0 ? 'needs-decision' : 'approved');

function stopWhenStalled(run: Run, { round, verdict, findings, listPath }: Reviewed) {
	if (verdict !== 'CHANGES_REQUESTED' || has(run, listPath) || round <= 1 || !stalled(run, round)) return;
	for (const item of findings) register(run, 'decision', `Not fixed (stalled): ${item.file}:${item.line} — ${item.claim}`);
	throw new Stop('no converge: two re-reviews did not lower the open CRITICALs', 'stalled');
}

function requireFixList(run: Run, { round, findings, listPath }: Reviewed) {
	const written = has(run, listPath);
	const accounted = accountedIds(run, listPath);
	const missing = findings.map((item) => item.id).filter((id) => !accounted.includes(id));
	if (written && missing.length === 0) return;
	halt(run, {
		id: 'decide-findings',
		title: `classify every finding of round ${round} and write ${listPath}, one line per finding: \`- F<n> <note>\` or \`Out: F<n> <f<n>|q<n>|issue <id>>\``,
		fragments: ['decide-findings'],
		notes: [...describeVerdict(run, 'none', round), ...(written ? [`Not accounted for: ${missing.join(', ')}`] : [])],
	});
}

function nothingToFix(waits: boolean, verdict: string): Step {
	if (waits) return { end: 'needs-decision' };
	if (verdict === 'APPROVED') return { end: 'approved' };
	throw new Stop('empty fix list: every finding of a CHANGES_REQUESTED round is out of hand', 'early');
}

function fixed(run: Run, fix: Fix) {
	const done = fixRound(run, fix);
	finalRunOfRound(run, fix.label);
	return done.snapshot;
}

function applyFixes(run: Run, reviewed: Reviewed): Step {
	const { round, verdict, findings, listPath } = reviewed;
	const ids = fixListIds(run, listPath);
	const criticalFixed = findings.some((item) => item.severity === 'CRITICAL' && ids.includes(item.id));
	const waits = openDoubts(metrics(run)).length > 0 && !criticalFixed;
	const answered = fixList(`r${round}b`);
	if (ids.length === 0 && !has(run, answered)) return nothingToFix(waits, verdict);
	const number = fixNumber(run, 'fix', round);
	const fix = { label: `fix${round}`, batch: `fix ${number}`, source: `${RUNS}/review_none.md`, listPath, findings };
	const snapshot = ids.length > 0 ? fixed(run, fix) : null;
	if (has(run, answered)) {
		const again = fixed(run, { ...fix, label: `fix${round}b`, batch: `fix ${number}b`, listPath: answered });
		return { snapshot: snapshot ?? again };
	}
	if (verdict === 'APPROVED') return { end: approvedEnd(run) };
	if (waits) return { end: 'needs-decision' };
	return { snapshot: snapshot as string };
}

function reviewRound(run: Run, state: State): Step {
	const { round } = state;
	once(run, /^review start /m, 'verify:end', 'review:start');
	if (!verdictOf(run, 'none', round))
		once(run, new RegExp(`^round ${round} \\w+ start `, 'm'), `round:${round}:${round === 1 ? 'first' : 'fix'}:start`);
	const verdict = panelRound(run, 'none', round, state.base);
	const findings = roundFindings(run, 'none', round);
	const reviewed = { round, verdict, findings, listPath: fixList(`r${round}`) };
	if (verdict === 'APPROVED' && findings.length === 0) return { end: approvedEnd(run) };
	stopWhenStalled(run, reviewed);
	requireFixList(run, reviewed);
	return applyFixes(run, reviewed);
}

export function reviewRounds(run: Run, state: State): string {
	for (;;) {
		const step = reviewRound(run, state);
		if ('end' in step) return step.end;
		state.base = step.snapshot;
		state.round += 1;
	}
}
