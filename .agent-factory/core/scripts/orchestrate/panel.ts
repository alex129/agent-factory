import { RUNS } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { template } from './blocks.ts';
import { environmentOfFile, unique } from './environments.ts';
import { remove, tool } from './io.ts';
import { launchMissing } from './launches.ts';
import { digestOf } from './paths.ts';
import { type Panel, panelLaunches } from './panel-launches.ts';
import { holdingEnvironments, roundFindings } from './panel-scope.ts';
import { range } from './repository.ts';
import { reviewContext, skillsOf, specBlock } from './review-inputs.ts';
import { list } from './text.ts';
import type { Launch, Run } from './types.ts';
import { verdictOf } from './verdicts.ts';

function consolidate(run: Run, command: string, { change, round }: Panel) {
	return tool(run, ['./review-consolidate.ts', './review-consolidate.mjs'], [command, '--change', change, '--round', String(round)]);
}

function checkedReports(run: Run, panel: Panel): string {
	const { round, base } = panel;
	const step = { id: 'panel', title: `review round ${round}` };
	for (;;) {
		const launches = panelLaunches(run, panel);
		if (launches.length === 0) throw new Refusal(`round ${round} has no reviewer to launch: the diff from ${base} touches nothing`);
		launchMissing(run, step, launches);
		const checked = consolidate(run, 'check', panel);
		if (checked.status === 0) return checked.stdout;
		const culprit = launches.find((launch) => checked.stderr.includes(launch.report));
		if (culprit === undefined || panel.rejected[culprit.report]) throw new Refusal(checked.stderr.trim());
		panel.rejected[culprit.report] = checked.stderr.trim().replace(/\s*\n\s*/g, ' ');
		remove(run, culprit.report);
	}
}

function verifierLaunch(run: Run, { change, round, base }: Panel, checked: string, ids: string[]): Launch {
	const report = `${RUNS}/review_${change}_r${round}_verify.md`;
	const listed = checked.split('\n').filter((line) => ids.includes(line.split(' ')[0]));
	const envs = unique(
		roundFindings(run, change, round)
			.filter((item) => ids.includes(item.id))
			.map((item) => environmentOfFile(run, item.file)),
	);
	const holding = holdingEnvironments(run, envs);
	const digests = (holding.length > 0 ? holding : ['none']).map((id) => digestOf(run.change, id)).join('\nDigest: ');
	return {
		role: 'finding-verifier',
		name: `${change === 'none' ? '' : `${change}_`}r${round}_verify`,
		report,
		text: () =>
			[
				template(run, 'finding-verifier', { report, digest: digests }).trimEnd(),
				...list('Findings', listed),
				`Diff: git diff ${range(run, base)}`,
				...reviewContext(run),
				...(listed.some((line) => / Correctness /.test(line)) ? specBlock(run, change) : []),
				...skillsOf(run, holding),
			].join('\n'),
	};
}

function verifyFindings(run: Run, panel: Panel, checked: string) {
	const needed = checked.match(/^Needs verification: (.*)$/m)?.[1] ?? 'none';
	if (needed === 'none') return;
	const launch = verifierLaunch(run, panel, checked, needed.split(' '));
	launchMissing(run, { id: 'verify-findings', title: `verify the findings of round ${panel.round}` }, [launch]);
}

export function panelRound(run: Run, change: string, round: number, base: string): string {
	const existing = verdictOf(run, change, round);
	if (existing) return existing;
	const panel: Panel = { change, round, base, rejected: {} };
	verifyFindings(run, panel, checkedReports(run, panel));
	const finalized = consolidate(run, 'finalize', panel);
	if (finalized.status !== 0) throw new Refusal(finalized.stderr.trim());
	return verdictOf(run, change, round) as string;
}
