import { matchesGlob } from 'node:path';
import { gateCommands, resolveBindingReferences, unitTestOf } from '../../scripts/project-binding.ts';
import { git } from './git.ts';
import { gradeHiddenTests } from './hidden-tests.ts';
import type { Binding, RedCommit } from './types.ts';

function runCommand(workdir: string, command: string) {
	return gradeHiddenTests({ workdir, command }).pass;
}

function commandsByEnvironment(binding: Binding, files: string[]) {
	const groups = new Map<string, string[]>();
	for (const file of files) {
		const environment = binding.environments.find((candidate) => candidate.paths.some((path) => file.startsWith(path)));
		const command = environment && unitTestOf({ tests: environment.tests ?? [] })?.run;
		if (command === undefined) continue;
		groups.set(command, [...(groups.get(command) ?? []), file]);
	}
	return [...groups].map(([command, groupFiles]) => `${command} ${groupFiles.join(' ')}`);
}

export function unitGlobs(binding: Binding | null) {
	return (binding?.environments ?? []).flatMap((environment) => unitTestOf({ tests: environment.tests ?? [] })?.files ?? []);
}

export function recordedRedCommits(workdir: string, binding: Binding | null, metricsText: string): RedCommit[] {
	const matchesRed = (file: string) => unitGlobs(binding).some((glob) => matchesGlob(file, glob));
	return [...metricsText.matchAll(/^batch (red|red-fix) ([0-9a-f]{7,40})\s*$/gm)].map(([, phase = '', sha = '']) => ({
		phase,
		sha,
		files: git(workdir, ['show', '--name-only', '--format=', sha])
			.split('\n')
			.filter((file) => file !== '' && matchesRed(file)),
	}));
}

export function redTestsPassAtFinal(workdir: string, binding: Binding, commits: RedCommit[]) {
	const redFiles = [...new Set(commits.flatMap((commit) => commit.files))];
	const finalCommands = commandsByEnvironment(binding, redFiles);
	return finalCommands.length > 0 && finalCommands.every((command) => runCommand(workdir, command));
}

export function redTestsFailInRed(workdir: string, binding: Binding, { commits, final }: { commits: RedCommit[]; final: string }) {
	const targets = commits
		.filter((commit) => commit.phase === 'red')
		.map((commit) => ({ sha: commit.sha, commands: commandsByEnvironment(binding, commit.files) }));
	if (targets.length === 0) return false;
	git(workdir, ['reset', '-q']);
	try {
		return targets.every(({ sha, commands }) => {
			git(workdir, ['checkout', '-q', '-f', sha]);
			return commands.some((command) => !runCommand(workdir, command));
		});
	} finally {
		git(workdir, ['checkout', '-q', '-f', final]);
	}
}

function distinctGateCommands(binding: Binding) {
	const { environments } = resolveBindingReferences(binding);
	return [...new Set(environments.flatMap(({ checks, tests }) => gateCommands({ checks, tests: tests ?? [] })))];
}

export function finalCommandsPass(workdir: string, binding: Binding | null) {
	const commands = binding === null ? [] : distinctGateCommands(binding);
	return commands.length > 0 && commands.every((command) => runCommand(workdir, command));
}
