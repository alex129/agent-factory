#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import { parseArguments, resolveVersion } from './arguments.ts';
import { build, check } from './generate.ts';
import { init } from './init.ts';
import { packageVersion, repositoryUrl } from './package-info.ts';
import { latestTag, type Run, relaunch } from './release.ts';
import { createReporter, type Reporter } from './reporter.ts';
import { runUpdate } from './update-command.ts';

interface Dependencies {
	env?: NodeJS.ProcessEnv;
	run?: Run;
	reporter?: Reporter;
}

export async function main(
	argv: string[],
	cwd = process.cwd(),
	{ env = process.env, run = spawnSync, reporter = createReporter({ env }) }: Dependencies = {},
) {
	const { command, from, version } = parseArguments(argv);
	const installs = command === 'init' || command === 'update';
	const isRelaunchedChild = version !== undefined && env.AGENT_FACTORY_TAG === version;
	if (installs && !isRelaunchedChild) {
		reporter.intro(version === undefined && from === undefined ? undefined : resolveVersion(from, version, packageVersion), cwd);
	}
	const projectRoot = repositoryRoot(cwd);
	let tag = version;
	if (installs && from === undefined) {
		tag ??= latestTag(repositoryUrl(), run);
		if (env.AGENT_FACTORY_TAG !== tag) return relaunch({ command, tag, cwd: projectRoot, env, run });
	}
	if (command === 'init') return init({ projectRoot, from, version: tag, reporter });
	if (command === 'update') return runUpdate({ projectRoot, from, version: tag, reporter });
	if (command === 'build') return build({ projectRoot, reporter });
	return check({ projectRoot, reporter });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
	try {
		await main(process.argv.slice(2));
	} catch (error) {
		const { message, fix } = error as Error & { fix?: string };
		createReporter().error(`agent-factory: ${message}${fix === undefined ? '' : `\n${fix}`}`);
		process.exitCode = 1;
	}
}
