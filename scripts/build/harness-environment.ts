import {
	type EnvironmentTest,
	HARNESS_ENVIRONMENT_ID,
	HARNESS_ENVIRONMENT_PATHS,
	type ProjectBinding,
	type ProjectEnvironment,
	UNIT_TEST_ID,
	unitTestOf,
} from '../project-binding.ts';

export type TableEnvironment = Pick<
	ProjectEnvironment,
	'id' | 'skills' | 'batch' | 'paths' | 'security_review' | 'domain_design_paths' | 'domain_design_skills'
> & { docs: { path: string; read_in_full: string[] }; checks?: string[]; ui?: { source: string }; tests: EnvironmentTest[] };

export const HARNESS_ENVIRONMENT = {
	id: HARNESS_ENVIRONMENT_ID,
	label: 'Harness',
	skills: [{ topic: 'plan review of the exploration note (orchestrator only)', names: ['plan-audit'] }],
	batch: {
		green_batches: 'one per coherent area',
		strategy:
			"Harness prose: green batches → review panel (no red rows, no close); harness code (hook or script code): red rows in that code's `*.test.mjs` → one batch per harness area → close when a close task is left",
		parallel: 'No (sequential)',
	},
	paths: HARNESS_ENVIRONMENT_PATHS,
	security_review: false,
	domain_design_paths: [],
	domain_design_skills: [],
};

const LINT_FILES_PLACEHOLDER = '<file> <file> …';
const HARNESS_UNIT_FILES = ['**/*.test.mjs'];

export function harnessEnvironmentOf(binding: Pick<ProjectBinding, 'harness'>) {
	if (binding.harness === undefined) return undefined;
	return { ...HARNESS_ENVIRONMENT, docs: binding.harness.docs };
}

export function environmentsWithHarness(binding: ProjectBinding): TableEnvironment[] {
	const { harness } = binding.tests.verification;
	const harnessEnvironment = harness === undefined ? undefined : harnessEnvironmentOf(binding);
	if (harness === undefined || harnessEnvironment === undefined) return binding.environments;
	const lint = binding.ci.lint_files.replace(LINT_FILES_PLACEHOLDER, 'harness scripts');
	const checks = binding.ci.lint_files === 'none' ? [harness] : [harness, lint];
	const runFile = binding.environments.map(unitTestOf).find((unit) => unit !== undefined)?.run_file ?? '';
	const tests = [{ id: UNIT_TEST_ID, files: HARNESS_UNIT_FILES, run: harness, run_file: runFile }];
	return [...binding.environments, { ...harnessEnvironment, tests, checks }];
}
