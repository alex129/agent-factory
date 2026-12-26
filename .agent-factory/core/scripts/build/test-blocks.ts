import { type DeclaredTestKind, type ProjectBinding, testKinds, unitTestOf } from '../project-binding.ts';
import { environmentsWithHarness } from './harness-environment.ts';
import { codeCell, EMPTY_CELL, gateOf, yesNo } from './table-cells.ts';

const ENVIRONMENT_CHECKS_HEADER = [
	'| Env | Unit projects | Unit files | Unit file run | Dir | UI root | Checks |',
	'|-----|---------------|------------|---------------|-----|---------|--------|',
];
const TEST_KINDS_HEADER = [
	'| Kind | Environment | Files | Skill | Before | Checks | Run | Dir | In session | Captures | UI |',
	'|------|-------------|-------|-------|--------|--------|-----|-----|------------|----------|----|',
];
const NO_TEST_KIND = 'No test kind is declared in this project.';

export function renderEnvironmentChecksBlock(binding: ProjectBinding) {
	const rows = environmentsWithHarness(binding).map((environment) => {
		const unit = unitTestOf(environment);
		const unitProjects = unit?.unit_projects ?? [];
		const uiRoot = environment.ui?.source === undefined ? EMPTY_CELL : `\`${environment.ui.source}\``;
		const fileRun = unit?.run_file ? `\`${unit.run_file}\`` : EMPTY_CELL;
		const dir = unit?.dir === undefined ? EMPTY_CELL : `\`${unit.dir}\``;
		return `| ${environment.id} | ${unitProjects.length === 0 ? EMPTY_CELL : unitProjects.join(', ')} | ${codeCell(unit?.files ?? [])} | ${fileRun} | ${dir} | ${uiRoot} | ${codeCell(gateOf(environment))} |`;
	});
	return [...ENVIRONMENT_CHECKS_HEADER, ...rows].join('\n');
}

function testKindRow(binding: ProjectBinding, kind: DeclaredTestKind) {
	const dir = kind.dir === undefined ? EMPTY_CELL : `\`${kind.dir}\``;
	const ui = binding.environments.find(({ id }) => id === kind.environment)?.ui?.source !== undefined;
	return `| ${kind.id} | ${kind.environment} | ${codeCell(kind.files)} | ${kind.skill} | ${codeCell(kind.before ?? [])} | ${codeCell(kind.checks ?? [])} | \`${kind.run_file}\` | ${dir} | ${yesNo(kind.in_session)} | ${yesNo(kind.captures)} | ${yesNo(ui)} |`;
}

export function renderTestKindsBlock(binding: ProjectBinding) {
	const kinds = testKinds(binding);
	if (kinds.length === 0) return NO_TEST_KIND;
	const rows = kinds.map((kind) => testKindRow(binding, kind));
	return [...TEST_KINDS_HEADER, ...rows].join('\n');
}
