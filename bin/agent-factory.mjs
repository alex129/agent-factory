#!/usr/bin/env node
import path from 'node:path';
import { buildManifest, PACKAGE_ROOT, writeManifest } from '../scripts/build.mjs';
import { runCheck } from '../scripts/check.mjs';
import { resolveProjectRoot } from '../scripts/project-root.mjs';
import { runSkillEvals } from '../scripts/skill-evals.mjs';

const USAGE = 'usage: agent-factory <build|check|test> [--project <dir>] [--out <dir>]';
const OPTIONS = { build: ['--project', '--out'], check: ['--project'], test: ['--project'] };

export function parseArguments(argv) {
	const [command, ...rest] = argv;
	if (!Object.hasOwn(OPTIONS, command ?? '')) throw new Error(command === undefined ? 'no command given' : `unknown command "${command}"`);
	const options = {};
	for (let index = 0; index < rest.length; index += 2) {
		const name = rest[index];
		const value = rest[index + 1];
		if (!OPTIONS[command].includes(name)) throw new Error(`${command} does not take "${name}"`);
		if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a directory`);
		options[name.slice(2)] = path.resolve(value);
	}
	return { command, project: options.project ?? resolveProjectRoot(), out: options.out ?? null };
}

function runBuild({ project, out }) {
	const manifest = buildManifest(project);
	const target = out ?? project;
	writeManifest(target, manifest);
	console.log(`agent-factory build -> ${manifest.files.length} files written under ${target}`);
}

function runTest({ project }) {
	const { violations, ranking } = runSkillEvals(project, PACKAGE_ROOT);
	if (violations.length > 0) {
		throw new Error(['skill eval violations:', ...violations.map(({ file, message }) => `  ${file}: ${message}`)].join('\n'));
	}
	console.log(`agent-factory test ok -> ${ranking.hits}/${ranking.total} routing prompts rank their skill in the top positions`);
}

const COMMANDS = { build: runBuild, check: ({ project }) => runCheck(project), test: runTest };

let command = 'agent-factory';
try {
	const parsed = parseArguments(process.argv.slice(2));
	command = `agent-factory ${parsed.command}`;
	COMMANDS[parsed.command](parsed);
} catch (error) {
	console.error(`${command} failed: ${error.message}`);
	console.error(USAGE);
	process.exit(1);
}
