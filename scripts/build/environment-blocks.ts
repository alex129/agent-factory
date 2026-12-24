import { environmentsByTasksRank, type ProjectBinding, type ProjectEnvironment, resolveProjectKey } from '../project-binding.ts';
import { environmentsWithHarness, type TableEnvironment } from './harness-environment.ts';
import { codeList, EMPTY_CELL, SECURITY_LENS_ON, CELL_ITEM_SEPARATOR } from './table-cells.ts';

const ENVIRONMENT_CONFIG_HEADER = [
	'| Env | Harness Path | Harness Docs (read in full) | Skills (by topic, loaded on demand) | Test Command | Paths | Domain design (paths → skills) | Security lens |',
	'|-----|-------------|-------------|--------------|--------------|-------|--------------|---------------|',
];

const BATCH_STRATEGIES_HEADER = [
	"The green batches of each environment are ordered steps of the entry's one `cycle` developer, after its contract and red tests and before its close work when a close task is left; `Parallel?` applies only across environments, never within one:",
	'',
	'| Env | Green batches | Strategy | Parallel? |',
	'|-----|---------|----------|-----------|',
];

const TEST_COMMANDS_HEADER = ['| Entorno | Comando |', '|---------|---------|'];

function skillsCell(skills: ProjectEnvironment['skills']) {
	return skills.map(({ topic, names }) => `${topic}: ${names.join(', ')}`).join(CELL_ITEM_SEPARATOR);
}

function domainDesignCell(environment: TableEnvironment) {
	if (environment.domain_design_paths.length === 0) return EMPTY_CELL;
	return `${codeList(environment.domain_design_paths)} → ${environment.domain_design_skills.join(', ')}`;
}

function securityLensCell(environment: TableEnvironment) {
	return environment.security_review ? SECURITY_LENS_ON : EMPTY_CELL;
}

export function renderEnvironmentConfigBlock(binding: ProjectBinding) {
	const rows = environmentsWithHarness(binding).map(
		(environment) =>
			`| ${environment.id} | \`${environment.docs.path}\` | ${environment.docs.read_in_full.join(', ')} | ${skillsCell(environment.skills)} | \`${environment.test_command}\` | ${codeList(environment.paths)} | ${domainDesignCell(environment)} | ${securityLensCell(environment)} |`,
	);
	return [...ENVIRONMENT_CONFIG_HEADER, ...rows].join('\n');
}

export function bindingTextBlock(dottedKey: string) {
	return (binding: ProjectBinding) => resolveProjectKey(binding, dottedKey).replace(/\s+$/, '');
}

const EXPLORE_ENVIRONMENTS_HEADER = ['| Signal in the idea | Environment |', '|---|---|'];
const ENVIRONMENT_PATHS_HEADER = ['| Path prefix | Environment |', '|---|---|'];

function withoutTrailingSlash(value: string) {
	return value.replace(/\/$/, '');
}

export function renderExploreEnvironmentsBlock(binding: ProjectBinding) {
	const rows = environmentsByTasksRank(binding).map(
		(environment) => `| ${environment.explore_signal} | ${environment.label} (\`${withoutTrailingSlash(environment.paths[0])}\`) |`,
	);
	return [...EXPLORE_ENVIRONMENTS_HEADER, ...rows].join('\n');
}

export function renderEnvironmentPathsBlock(binding: ProjectBinding) {
	const rows = environmentsWithHarness(binding).map((environment) => `| ${codeList(environment.paths)} | ${environment.id} |`);
	return [...ENVIRONMENT_PATHS_HEADER, ...rows].join('\n');
}

export function renderBatchStrategiesBlock(binding: ProjectBinding) {
	const rows = environmentsWithHarness(binding).map(({ id, batch }) => `| ${id} | ${batch.green_batches} | ${batch.strategy} | ${batch.parallel} |`);
	return [...BATCH_STRATEGIES_HEADER, ...rows].join('\n');
}

export function renderTestCommandsBlock(binding: ProjectBinding) {
	const rows = binding.test_commands.map(({ label, command }) => `| ${label} | \`${command}\` |`);
	return [...TEST_COMMANDS_HEADER, ...rows].join('\n');
}
