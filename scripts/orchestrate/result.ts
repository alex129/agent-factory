import { finalRunLine } from './final-run.ts';
import { homedir } from 'node:os';
import { METRICS, RUNS } from '../run-state/record.ts';
import { parseMetricsFile } from '../run-metrics/metrics-file.ts';
import { template } from './blocks.ts';
import { environmentOfFile, unique } from './environments.ts';
import { fixListIds } from './fix.ts';
import { gitOut, has, metrics, read, runFiles, tool, write } from './io.ts';
import { launchMissing } from './launches.ts';
import { digestOf, fixList, PLAN, RESULT, SUMMARY } from './paths.ts';
import { PLAN_BLOCK, requiredPlan } from './plan.ts';
import { sectionOf } from './reports.ts';
import { baseBranch, baseRef, blockStart, changedSince, currentBranchName } from './repository.ts';
import { entries, latestVerifyReports } from './review-inputs.ts';
import { register } from './run-record.ts';
import { Stop } from './signals.ts';
import { list } from './text.ts';
import { roundFindings } from './panel-scope.ts';
import type { Launch, Run } from './types.ts';

const REVERT = `${RUNS}/revert_none.md`;

function migrationFolders(run: Run): string[] {
	const folder = run.binding.migrations?.folder;
	if (!folder || folder === 'none') return [];
	return unique(
		changedSince(run, blockStart(run))
			.filter((file) => file.startsWith(folder))
			.map((file) => file.slice(0, folder.length) + file.slice(folder.length).split('/')[0])
			.filter((path) => path !== run.binding.migrations?.lock_file),
	);
}

function revertLaunch(run: Run, folders: string[]): Launch {
	const start = blockStart(run);
	const env = environmentOfFile(run, `${folders[0]}/x`) ?? (requiredPlan(run).environments?.[0] as string);
	return {
		role: 'revert-planner',
		name: 'revert',
		report: REVERT,
		text: () =>
			[
				template(run, 'revert-planner', { report: REVERT, digest: digestOf(run.change, env) }).trimEnd(),
				`Base: ${baseRef(run)} (merge-base ${start})`,
				...list('Migration folders', folders),
			].join('\n'),
	};
}

export function revertPlanner(run: Run) {
	const folders = migrationFolders(run);
	if (folders.length === 0) return;
	try {
		launchMissing(run, { id: 'rollback', title: 'assess the migrations', fragments: ['migrations'] }, [revertLaunch(run, folders)]);
	} catch (error) {
		if (!(error instanceof Stop)) throw error;
		register(run, 'decision', 'Rollback: not assessed — the revert-planner left no report');
	}
}

function fixedAfterLastReview(run: Run, end: string): string[] {
	if (end !== 'needs-decision') return [];
	return [fixList(`r${run.round}`), fixList(`r${run.round}b`)].filter((path) => has(run, path)).flatMap((path) => fixListIds(run, path));
}

function openFindingLists(run: Run, end: string): string[] {
	const fixed = fixedAfterLastReview(run, end);
	const findings = roundFindings(run, 'none', run.round);
	const linesOf = (wasFixed: boolean) =>
		findings
			.filter((item) => fixed.includes(item.id) === wasFixed)
			.map((item) => `${item.id} ${item.severity} ${item.file}:${item.line} — ${item.claim}`);
	return [...list('Unresolved findings', linesOf(false)), ...list('Fixed after the last review, not reviewed again', linesOf(true))];
}

function rejectedFindings(run: Run): string[] {
	return runFiles(run, /^review_none_r\d+\.md$/).flatMap((path) =>
		sectionOf(read(run, path), 'Rejected')
			.split('\n')
			.filter((line) => line.startsWith('- ')),
	);
}

function metricsSection(run: Run, start: string): string {
	const events = run.binding.telemetry.events_log.replace(/^~/, homedir());
	const section = tool(run, ['./run-metrics.mjs', './run-metrics.ts'], ['section', events, METRICS, '--base', start]);
	return section.status === 0 ? section.stdout.trim() : '## Metrics\nnot measured';
}

function rollbackSection(run: Run): string[] {
	if (!has(run, REVERT)) return [];
	const rollback = read(run, REVERT)
		.split(/^### [^\n]*$/m)
		.at(-1)
		?.trim();
	return [`## ${run.binding.reports?.sections?.rollback ?? 'Rollback'}`, rollback ?? ''];
}

function planProse(run: Run): string {
	return read(run, PLAN)
		.replace(/\r/g, '')
		.replace(PLAN_BLOCK, '')
		.replace(/^# .*\n/, '')
		.trim();
}

const planEntryLines = (run: Run) =>
	requiredPlan(run)
		.entries.map((entry) => `${entry.id} — ${entry.summary}`)
		.join('\n');

const planSection = (run: Run) => (run.plan ? ['## Plan', planProse(run) || planEntryLines(run)] : []);

const verdictLabel = (stop: string | null, end: string) => (end === 'approved' ? 'APPROVED' : `unapproved — ${stop ?? end}`);

function summarySections(run: Run, stop: string | null, end: string, start: string): string[] {
	const doubts = entries(run, 'doubts');
	const first = doubts.includes('what-change');
	return [
		read(run, SUMMARY).trim(),
		...(end === 'approved' ? [] : [`Run ended unapproved — ${stop ?? end} (round ${run.round})`]),
		...(first ? [doubts] : []),
		...planSection(run),
		entries(run, 'decisions'),
		...(first ? [] : [doubts]),
		entries(run, 'follow-ups'),
		'## Changes',
		`${gitOut(run, 'diff', '--stat', start)}\n${gitOut(run, 'status', '--short')}`.trim(),
	];
}

type Ending = { stop: string | null; end: string };

export function writeResult(run: Run, { stop, end }: Ending) {
	const start = blockStart(run);
	const branch = currentBranchName(run);
	const section = metricsSection(run, start);
	const rollback = rollbackSection(run);
	const text = [
		...summarySections(run, stop, end, start),
		'## Verification',
		latestVerifyReports(run).join(', ') || 'None',
		'## Review',
		`Verdict: ${verdictLabel(stop, end)}`,
		...list('Rejected findings', rejectedFindings(run)),
		...(end === 'approved' ? [] : openFindingLists(run, end)),
		...rollback,
		section,
		'## deliver-pr Inputs',
		'- Change: none',
		`- **Base**: ${baseBranch(run)}`,
		`- **Push target**: ${branch}`,
		`- Block verdict: ${verdictLabel(stop, end)} (rounds: ${parseMetricsFile(metrics(run)).counts.reviewRounds})`,
		`Final run: ${finalRunLine(run)}`,
		'## Commits',
		run.afterApproval ? run.afterPanel.join('\n') || 'None' : 'None',
	].join('\n\n');
	write(run, RESULT, `${text}\n`);
}
