import type { ProjectBinding } from '../project-binding.ts';

function sessionKindRuns(binding: ProjectBinding) {
	return binding.tests.kinds.filter((kind) => kind.in_session === true || kind.captures === true).map((kind) => kind.run);
}

export function developerHarnessRunsNote(binding: ProjectBinding) {
	const { harness_build: build, harness_check: check, harness_test: test } = binding.tests.verification;
	const commands = [build, check, test].filter((command) => command !== undefined).map((command) => `\`${command}\``);
	if (commands.length === 0) return '';
	const list = commands.length === 1 ? commands[0] : `${commands.slice(0, -1).join(', ')} and ${commands.at(-1)}`;
	const redRows =
		test === undefined ? '' : `: a harness red row runs only through \`${test}\`, so that is how a harness green batch runs its red rows`;
	return ` In a batch of the \`harness\` environment you may also run ${list}${redRows}.`;
}

function allowedRunsList(forms: string[]) {
	return forms.map((form) => `\`${form}\``).join(', ');
}

export function developerAllowedRuns(binding: ProjectBinding) {
	const { unit, verification } = binding.tests;
	const lintRuns = [binding.ci.lint_files, binding.ci.format_files].filter((command) => command !== 'none');
	return allowedRunsList([unit.run_file, verification.package_typecheck, ...sessionKindRuns(binding), ...lintRuns]);
}
