import type { SpawnSyncOptions } from 'node:child_process';
import { repositoryUrl } from './package-info.ts';
import { releaseTagIn, remoteOf } from './release-tags.ts';

export type Run = (command: string, args: string[], options: SpawnSyncOptions) => { status: number | null; stdout?: string | Buffer; error?: Error };

export function latestTag(url: string, run: Run) {
	const remote = remoteOf(url);
	const result = run('git', ['ls-remote', '--tags', '--refs', '--sort=-v:refname', remote, 'v*'], {
		encoding: 'utf8',
		env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
	});
	const tag = result.status === 0 ? releaseTagIn(String(result.stdout)) : undefined;
	if (tag === undefined) throw new Error(`cannot read release tags from ${remote}`);
	return tag;
}

interface Relaunch {
	command: string;
	tag: string;
	cwd: string;
	env: NodeJS.ProcessEnv;
	run: Run;
}

export function relaunch({ command, tag, cwd, env, run }: Relaunch) {
	const result = run('npx', ['--yes', `${repositoryUrl()}#${tag}`, command, tag], {
		cwd,
		stdio: 'inherit',
		env: { ...env, AGENT_FACTORY_TAG: tag },
		shell: process.platform === 'win32',
	});
	process.exitCode = result.error !== undefined || result.status === null ? 1 : result.status;
}
