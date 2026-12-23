import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { metricsPath } from './files.ts';
import { currentBranch } from './git.ts';
import { RUNS, stamp } from './record.ts';
import { Refusal } from './refusal.ts';
import type { Clock } from './types.ts';

const IDENTITY_KEYS = ['issue', 'change', 'lane', 'size', 'environments', 'context', 'harnessVersion', 'conventions'];
const IDENTITY_FIXED: Record<string, string> = { change: 'none', lane: 'issue' };
const FLAGS = ['--no-tokens', '--resume'];

function identityValues(args: string[]): Record<string, string> {
	const values = { ...IDENTITY_FIXED };
	for (const arg of args.filter((item) => !FLAGS.includes(item))) {
		const separator = arg.indexOf('=');
		const key = separator === -1 ? '' : arg.slice(0, separator);
		if (!IDENTITY_KEYS.includes(key) || key in IDENTITY_FIXED) throw new Refusal(`unknown init argument "${arg}"`);
		values[key] = arg.slice(separator + 1);
	}
	return values;
}

function removeEntries(directory: string) {
	for (const file of readdirSync(directory).filter((name) => /^entry_.+\.md$/.test(name))) rmSync(join(directory, file));
}

export function init(args: string[], { cwd, now }: Clock) {
	const resume = args.includes('--resume');
	const values = identityValues(args);
	const lines = IDENTITY_KEYS.filter((key) => values[key] !== undefined).map((key) => `${key} ${values[key]}`);
	const branch = currentBranch(cwd);
	if (branch !== null) lines.push(`branch ${branch}`);
	if (!resume) lines.push(`plan start ${stamp(now)}`);
	const directory = join(cwd, RUNS);
	mkdirSync(directory, { recursive: true });
	if (!resume) removeEntries(directory);
	writeFileSync(metricsPath(cwd), `${lines.join('\n')}\n`);
	if (!args.includes('--no-tokens') && !resume) writeFileSync(join(directory, 'tokens.md'), '');
}
