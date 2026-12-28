import { posix } from 'node:path';
import { issuesOf, listCaptures } from '../captures.ts';
import { git } from '../run-state/git.ts';
import { checkRun, METRICS, RUNS } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { block, halt, template } from './blocks.ts';
import { unique } from './environments.ts';
import { captureFiles, chosenFiles, hasSessionlessKinds, kindFiles, SKIPPED_PREFIX, skippedFinalRun } from './final-run.ts';
import { fixRound } from './fix.ts';
import { fixNumber } from './fix-numbers.ts';
import { gitOut, has, metrics, read, remove } from './io.ts';
import { attempts, launchMissing, recordFailure, status } from './launches.ts';
import { answerFile, digestOf, RESULT, SUMMARY } from './paths.ts';
import { requiredPlan } from './plan.ts';
import { sectionOf } from './reports.ts';
import { baseBranch, baseRef, branchRef, currentBranchName, projectBase } from './repository.ts';
import { writeResult } from './result.ts';
import { accept, accepted, once, ops } from './run-record.ts';
import { deliverName, isAnswered } from './end-run.ts';
import { Stop } from './signals.ts';
import { list } from './text.ts';
import { terminal } from './terminal.ts';
import type { Launch, Run, State } from './types.ts';
import { environmentsTouched, presentFiles } from './verification.ts';

const isAncestor = (run: Run, commit: string, of = 'HEAD') => git(run.cwd, ['merge-base', '--is-ancestor', commit, of]).status === 0;

function mergeOrHalt(run: Run, ref: string, options: string[] = []) {
	if (isAncestor(run, ref)) return;
	const merged = git(run.cwd, ['merge', '--no-commit', '--no-edit', '--no-ff', ...options, ref]);
	if (merged.status === 0 && git(run.cwd, ['commit', '--no-edit']).status === 0) return;
	halt(run, {
		id: 'base-merge',
		title: `the merge of ${ref} conflicts: resolve it through a fix round, then commit it`,
		fragments: ['deliver'],
		notes: [gitOut(run, 'diff', '--name-only', '--diff-filter=U')],
	});
}

const fetchOrigin = (run: Run, ref: string) => git(run.cwd, ['fetch', '--no-tags', 'origin', ref]);

function updateBase(run: Run) {
	if (gitOut(run, 'remote') === '') return;
	fetchOrigin(run, baseBranch(run));
	mergeOrHalt(run, baseRef(run));
}

function requireRecord(run: Run) {
	if (!has(run, METRICS)) throw new Refusal(`${METRICS} is missing: there is no run record to unstack`);
	const wrongBranch = checkRun(metrics(run), currentBranchName(run) || null);
	if (wrongBranch) throw new Refusal(wrongBranch);
}

export function unstackBranch(run: Run, blocker: string, merged: string): string {
	requireRecord(run);
	const base = projectBase(run);
	if (gitOut(run, 'remote') !== '') for (const ref of [base, blocker]) fetchOrigin(run, ref);
	const ref = branchRef(run, base);
	if (!gitOut(run, 'rev-parse', '--verify', '--quiet', `${blocker}^{commit}`)) throw new Refusal(`--blocker ${blocker} is not a known commit`);
	if (!isAncestor(run, merged, ref)) throw new Refusal(`--merged ${merged} is not in ${ref}`);
	if (!isAncestor(run, blocker, merged)) {
		mergeOrHalt(run, blocker);
		mergeOrHalt(run, `${merged}^`);
		mergeOrHalt(run, merged, ['-s', 'ours']);
	}
	mergeOrHalt(run, ref);
	ops(run, `base=${base}`);
	return ref;
}

const delivererReport = (turn: number) => `${RUNS}/deliver_none${turn === 1 ? '' : `-r${turn}`}.md`;

const finalReport = (final: string) => `${RUNS}/verify_none_${final}.md`;

function delivererLaunch(run: Run, name: string, turn: number): Launch {
	const report = delivererReport(turn);
	return {
		role: 'deliverer',
		name,
		report,
		stale: [answerFile(name)],
		text: () =>
			[
				template(run, 'deliverer', { report, digest: 'none' })
					.replace(/^Digest: none\n/m, '')
					.trimEnd(),
				`Context: ${metrics(run).match(/^context (\S+)/m)?.[1] ?? 'interactive'}`,
				`Result file: ${RESULT}`,
			].join('\n'),
	};
}

function finalFiles(run: Run): string[] {
	const block = unique(run.files);
	const files = unique([...kindFiles(run, block), ...captureFiles(run, block)]);
	if (!hasSessionlessKinds(run)) return files;
	const answer = answerFile('final');
	if (!has(run, answer))
		halt(run, {
			id: 'final-run',
			title: `list in ${answer} the impacted files the test-impact skill chooses (one per line, or None)`,
			fragments: ['deliver'],
		});
	return unique([...files, ...chosenFiles(run, answer)]);
}

function finalLaunch(run: Run, { name, report }: { name: string; report: string }, listed: string[]): Launch {
	return {
		role: 'verify-runner',
		name,
		report,
		text: () => {
			const environments = requiredPlan(run).environments as string[];
			return [
				template(run, 'final-run', { report, digest: environments.map((id) => digestOf(run.change, id)).join('\nDigest: ') }).trimEnd(),
				`Environments: ${environmentsTouched(run, listed).join(', ')}`,
				...list('Created/Modified files of the block', presentFiles(run)),
				...list('Files', listed),
			].join('\n');
		},
	};
}

function clearCaptures(run: Run, name: string, listed: string[]) {
	const cleared = `${name}_captures`;
	if (captureFiles(run, listed).length === 0 || accepted(run, cleared)) return;
	const issues = issuesOf(requiredPlan(run));
	const dir = run.binding.tests.ui_evidence_dir;
	if (dir) for (const file of listCaptures(run.cwd, { dir, issues }, ['--others', '--ignored', '--exclude-standard'])) remove(run, file);
	accept(run, cleared);
}

const HANDED_BACK_FINAL_RUN = /^\s*-\s*\W*(?:kind:\s*)?final-run\b/m;

function tookOverFinalRun(run: Run, turn: number): boolean {
	const report = delivererReport(turn);
	return status(run, deliverName(turn), report) === 'done' || HANDED_BACK_FINAL_RUN.test(sectionOf(read(run, report), 'Handback'));
}

function unresolvedFirstReport(run: Run, turn: number): string[] {
	const first = finalReport('final1');
	if (!run.finalRun?.includes(first)) return [];
	const earlier = Array.from({ length: turn - 1 }, (_, index) => index + 1);
	return earlier.some((previous) => tookOverFinalRun(run, previous)) ? [] : [first];
}

function deliverLaunches(run: Run, state: State, name: string) {
	const turn = state.delivery;
	const deliverer = delivererLaunch(run, name, turn);
	const listed = finalFiles(run);
	const skippedBefore = run.finalRun?.startsWith(SKIPPED_PREFIX) === true;
	if (listed.length === 0) run.finalRun = skippedFinalRun(run);
	const again = turn > 1 && !skippedBefore;
	const recaptured = state.fixedAfterDelivery ? captureFiles(run, unique(run.files)) : [];
	const files = again ? recaptured : listed;
	if (files.length === 0) return { deliverer, launches: [deliverer] };
	const final = `final1${again ? `-r${turn}` : ''}`;
	const report = finalReport(final);
	clearCaptures(run, final, files);
	run.finalRun = `running — ${[...(again ? unresolvedFirstReport(run, turn) : []), report].join(', ')}`;
	return { deliverer, launches: [deliverer, finalLaunch(run, { name: final, report }, files)] };
}

function launchDelivery(run: Run, state: State): { report: string; delivered: string } {
	const turn = state.delivery;
	const name = deliverName(turn);
	if (turn === 1 && attempts(run, name) === 0) {
		updateBase(run);
		once(run, /^deliver start /m, 'deliver:start');
	}
	const { deliverer, launches } = deliverLaunches(run, state, name);
	const delivered = status(run, deliverer.name, deliverer.report);
	const [, final] = launches;
	if (!isAnswered(run, turn)) writeResult(run, { stop: state.stop, end: state.end as string });
	if (delivered === 'absent' || (final !== undefined && status(run, final.name, final.report) === 'absent'))
		launchMissing(run, { id: 'deliver', title: 'deliver the block' }, launches);
	return { report: deliverer.report, delivered };
}

function requireAnswer(run: Run, turn: number, { report, delivered }: { report: string; delivered: string }) {
	const answer = answerFile(deliverName(turn));
	if (has(run, answer)) return answer;
	if (delivered === 'done')
		halt(run, {
			id: 'done',
			title: `print the Delivery summary of ${report}`,
			fragments: ['deliver', 'pr-events'],
			last: true,
		});
	halt(run, {
		id: 'handback',
		title: `run the handback of ${report}: write its fix list in ${answer}`,
		fragments: ['deliver'],
	});
}

export function deliver(run: Run, state: State) {
	const turn = state.delivery;
	const launched = launchDelivery(run, state);
	const answer = requireAnswer(run, turn, launched);
	state.delivery += 1;
	run.afterApproval = true;
	state.fixedAfterDelivery = !/^Relaunch\b/m.test(read(run, answer));
	if (!state.fixedAfterDelivery) return;
	const batch = `fix after approval ${fixNumber(run, 'fix after approval', turn)}`;
	const fix = { label: `handback${turn}`, batch, source: launched.report, listPath: answer, findings: [] };
	const done = fixRound(run, fix);
	const excluded = run.binding.ci.review_excluded_paths ?? [];
	const reviewable = done.files.filter((file) => !excluded.some((glob) => posix.matchesGlob(file, glob)));
	if (state.end !== 'approved' || reviewable.length === 0) return;
	if (!accepted(run, `${fix.label}_summary`)) {
		remove(run, SUMMARY);
		accept(run, `${fix.label}_summary`);
	}
	state.base = done.snapshot;
	state.round += 1;
	state.review = true;
}

export function deliverStopped(run: Run, state: State, error: Stop): string {
	const stopped = { ...state, end: error.end, stop: error.reason };
	let { fragments } = error;
	for (;;) {
		const turn = stopped.delivery;
		try {
			terminal(run, stopped, fragments);
			if (run.noPr) return block(run, { id: 'done', title: `stopped: ${stopped.stop}; present ${RESULT}`, last: true });
			deliver(run, stopped);
		} catch (failure) {
			if (failure instanceof Stop) recordFailure(run, failure);
			if (!(failure instanceof Stop) || stopped.delivery === turn) throw failure;
			Object.assign(stopped, { end: failure.end, stop: failure.reason });
			({ fragments } = failure);
		}
	}
}
