import path from 'node:path';
import { harnessCommandWithoutTest, type ProjectBinding } from '../project-binding.ts';
import { ruleAppsFromBinding } from './appendix.ts';
import { environmentsWithHarness } from './harness-environment.ts';
import { CLAUDE_SKILLS_DIR, CODEX_SKILLS_DIR } from './layout.ts';

const GENERATED_CONVENTION_PATHS = [
	`${CLAUDE_SKILLS_DIR}/`,
	`${CODEX_SKILLS_DIR}/`,
	'.claude/rules/',
	'CLAUDE.md',
	'AGENTS.md',
	'harness/project.yaml',
];

function conventionSources(binding: ProjectBinding) {
	const docs = binding.environments
		.filter((environment) => environment.docs.conventions !== 'none')
		.map((environment) => path.posix.join(environment.docs.path, environment.docs.conventions));
	const designConventions = binding.design?.conventions;
	const design = designConventions === undefined || designConventions === 'none' ? [] : [path.posix.normalize(designConventions)];
	const linters = [binding.ci.lint_config ?? 'none']
		.flat()
		.filter((file) => file !== 'none')
		.map((file) => path.posix.normalize(file));
	return [...docs, ...design, ...linters, '.agents/skills/'];
}

function declaredHarnessChecks(binding: ProjectBinding) {
	const { verification } = binding.tests;
	if (verification.harness === undefined) return [];
	const checks = environmentsWithHarness(binding).at(-1)?.checks ?? [];
	const reduced = harnessCommandWithoutTest(verification);
	return reduced === undefined ? checks : [...checks, reduced];
}

function testsOutput({ tests }: ProjectBinding) {
	return {
		unit: { files: tests.unit.files, run_file: tests.unit.run_file },
		support: tests.support,
		ui_evidence_dir: tests.ui_evidence_dir,
		kinds: tests.kinds.map((kind) => ({
			id: kind.id,
			files: kind.files,
			dir: kind.dir,
			run: kind.run,
			checks: kind.checks,
			in_session: kind.in_session,
			captures: kind.captures,
		})),
		verification: { package_typecheck: tests.verification.package_typecheck },
	};
}

export function buildAgentFactoryBinding(binding: ProjectBinding) {
	const output = {
		conventions: {
			sources: conventionSources(binding),
			generated: [...GENERATED_CONVENTION_PATHS, ...ruleAppsFromBinding(binding).map((app) => `apps/${app}/AGENTS.md`)],
		},
		code_roots: binding.code_roots,
		environments: binding.environments.map((environment) => ({
			id: environment.id,
			paths: environment.paths,
			unit_projects: environment.tests?.unit_projects,
			checks: environment.checks,
			test_command: environment.test_command,
		})),
		tracker: { name: binding.tracker.name },
		harness_checks: declaredHarnessChecks(binding),
		tests: testsOutput(binding),
		ci: {
			base_branch: binding.ci.base_branch,
			main_branch: binding.ci.main_branch,
			lint_files: binding.ci.lint_files,
			format_files: binding.ci.format_files,
		},
	};
	return `${JSON.stringify(output, null, '\t')}\n`;
}
