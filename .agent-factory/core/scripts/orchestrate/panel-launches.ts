import { RUNS } from '../run-state/record.ts';
import { template } from './blocks.ts';
import { environment, unique } from './environments.ts';
import { digestOf } from './paths.ts';
import { type DesignGroup, panelScope, type Scope } from './panel-scope.ts';
import { claimsBlock, devReports, resultsBlock, reviewContext, specBlock } from './review-inputs.ts';
import { reviewerText } from './reviewer-text.ts';
import { list, REJECTED } from './text.ts';
import type { Launch, Run } from './types.ts';

export type Panel = { change: string; round: number; base: string; rejected: Record<string, string> };

const reportOf = ({ change, round }: Panel, suffix: string) => `${RUNS}/review_${change}_r${round}_${suffix}.md`;

const prefixOf = ({ change }: Panel) => (change === 'none' ? '' : `${change}_`);

function reviewerLaunches(run: Run, panel: Panel, scope: Scope): Launch[] {
	const { round, base, rejected } = panel;
	const paths = (id: string) => unique(environment(run, id)?.paths ?? []).join(' ') || '.';
	return scope.reviewers.map((id) => {
		const report = reportOf(panel, `reviewer_${id}`);
		const diffPaths = () => (scope.touched.length === 0 ? '.' : paths(id));
		return {
			role: 'reviewer',
			name: `${prefixOf(panel)}r${round}_reviewer_${id}`,
			report,
			text: () => reviewerText(run, { name: 'reviewer', report, envs: [id], diffPaths: diffPaths(), base, round, rejected: rejected[report] }),
		};
	});
}

function securityLaunch(run: Run, panel: Panel, scope: Scope): Launch {
	const { round, base, rejected } = panel;
	const report = reportOf(panel, 'security');
	const envs = scope.touched.length > 0 ? scope.touched : scope.reviewers;
	return {
		role: 'reviewer-security',
		name: `${prefixOf(panel)}r${round}_security`,
		report,
		text: () => reviewerText(run, { name: 'reviewer-security', report, envs, diffPaths: '.', base, round, rejected: rejected[report] }),
	};
}

function designText(run: Run, { change, round, rejected }: Panel, { env, group, total }: DesignGroup, report: string): string {
	return [
		template(run, 'design-reviewer', { report, digest: digestOf(run.change, env) }).trimEnd(),
		`Change: ${change}`,
		`Round: ${round}`,
		`Group ${group} of ${total}`,
		'Diff: git status --short',
		...reviewContext(run),
		...list('Developer reports (local captures)', devReports(run)),
		`Captures directory: ${run.binding.tests.ui_evidence_dir}`,
		...resultsBlock(run),
		...specBlock(run, change),
		...claimsBlock(run),
		...(rejected[report] ? [`${REJECTED}${rejected[report]}`] : []),
	].join('\n');
}

function designLaunch(run: Run, panel: Panel, group: DesignGroup): Launch {
	const source = `design_${group.env}-g${group.group}`;
	const report = reportOf(panel, source);
	return {
		role: 'design-reviewer',
		name: `${prefixOf(panel)}r${panel.round}_${source}`,
		report,
		text: () => designText(run, panel, group, report),
	};
}

export function panelLaunches(run: Run, panel: Panel): Launch[] {
	const scope = panelScope(run, panel.change, panel.round, panel.base);
	return [
		...reviewerLaunches(run, panel, scope),
		...(scope.security ? [securityLaunch(run, panel, scope)] : []),
		...scope.groups.map((group) => designLaunch(run, panel, group)),
	];
}
