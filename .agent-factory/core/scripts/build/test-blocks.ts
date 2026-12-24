import type { ProjectBinding, ProjectTestKind } from '../project-binding.ts';
import { environmentsWithHarness } from './harness-environment.ts';
import { codeCell, EMPTY_CELL, yesNo } from './table-cells.ts';

const ENVIRONMENT_CHECKS_HEADER = ['| Env | Unit projects | UI root | Checks |', '|-----|---------------|---------|--------|'];
const TEST_KINDS_HEADER = [
	'| Kind | Environment | Files | Skill | Before | Checks | Run | Dir | In session | Captures | UI |',
	'|------|-------------|-------|-------|--------|--------|-----|-----|------------|----------|----|',
];
const NO_TEST_KIND = 'No test kind is declared in this project.';

export function renderEnvironmentChecksBlock(binding: ProjectBinding) {
	const rows = environmentsWithHarness(binding).map((environment) => {
		const unitProjects = environment.tests?.unit_projects ?? [];
		const uiRoot = environment.ui?.source === undefined ? EMPTY_CELL : `\`${environment.ui.source}\``;
		return `| ${environment.id} | ${unitProjects.length === 0 ? EMPTY_CELL : unitProjects.join(', ')} | ${uiRoot} | ${codeCell(environment.checks ?? [])} |`;
	});
	return [...ENVIRONMENT_CHECKS_HEADER, ...rows].join('\n');
}

function testKindRow(binding: ProjectBinding, kind: ProjectTestKind) {
	const dir = kind.dir === undefined ? EMPTY_CELL : `\`${kind.dir}\``;
	const ui = binding.environments.find(({ id }) => id === kind.environment)?.ui?.source !== undefined;
	return `| ${kind.id} | ${kind.environment} | ${codeCell(kind.files)} | ${kind.skill} | ${codeCell(kind.before ?? [])} | ${codeCell(kind.checks ?? [])} | \`${kind.run}\` | ${dir} | ${yesNo(kind.in_session)} | ${yesNo(kind.captures)} | ${yesNo(ui)} |`;
}

export function renderTestKindsBlock(binding: ProjectBinding) {
	const { kinds } = binding.tests;
	if (kinds.length === 0) return NO_TEST_KIND;
	const rows = kinds.map((kind) => testKindRow(binding, kind));
	return [...TEST_KINDS_HEADER, ...rows].join('\n');
}
