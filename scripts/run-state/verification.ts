import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { joinArgv } from '../../hooks/lib/command-template.ts';
import type { Binding } from '../../hooks/lib/scoped-runs.ts';
import { declaredTemplates, matchesTemplate } from '../../hooks/lib/verify-wrapper.ts';
import { appendRecordLines, metricsPath, readMetrics, repositoryPath } from './files.ts';
import { git } from './git.ts';
import { METRICS, RUNS, recordedHarnessVersion, verifyAcceptLine, verifyLine } from './record.ts';
import { Refusal } from './refusal.ts';
import { worktreeTree } from './tree.ts';
import type { CommandContext, CommandResult } from './types.ts';

function readBinding(cwd: string): Partial<Binding> {
	try {
		return JSON.parse(readFileSync(join(cwd, '.agent-factory', 'binding.json'), 'utf8'));
	} catch {
		return {};
	}
}

export function verify(args: string[], { cwd }: CommandContext): CommandResult {
	const [kind] = args;
	const separator = args.indexOf('--');
	if ((kind !== 'gate' && kind !== 'final') || separator !== 1 || separator === args.length - 1) {
		throw new Refusal('verify needs <gate|final> -- <command>');
	}
	const command = joinArgv(args.slice(separator + 1));
	if (!matchesTemplate(command, declaredTemplates(readBinding(cwd), kind))) {
		throw new Refusal(`"${command}" matches no ${kind === 'final' ? 'test kind run' : 'environment or test kind check'} the project declares`);
	}
	const ran = spawnSync('bash', ['-c', command], { cwd, stdio: 'inherit' });
	const code = ran.status ?? 1;
	if (existsSync(metricsPath(cwd))) appendRecordLines(metricsPath(cwd), [verifyLine(kind, code === 0, worktreeTree(cwd), command)]);
	return { code, stdout: '', stderr: '' };
}

function changedSinceHarnessVersion(cwd: string, version: string): string[] {
	const diff = git(cwd, ['diff', '--name-only', version]);
	if (diff.status !== 0) throw new Refusal(`cannot read the changes since harnessVersion ${version}: ${diff.stderr.trim()}`);
	const untracked = git(cwd, ['ls-files', '--others', '--exclude-standard']);
	const added = untracked.stdout.split('\n').filter((name) => !name.startsWith(`${RUNS}/`));
	return [...diff.stdout.split('\n'), ...added].filter(Boolean);
}

function acceptedTarget(cwd: string, file: string): string {
	const target = repositoryPath(realpathSync(cwd), file);
	if (target === '' || target === '..' || target.startsWith('../') || isAbsolute(target)) {
		throw new Refusal(`${file} is outside the repository: only a file of the repository can be accepted`);
	}
	return target;
}

export function verifyAccept(args: string[], { cwd }: CommandContext): CommandResult {
	const [command, file] = args;
	if (args.length !== 2 || command === '' || file === '') throw new Refusal('verify-accept needs "<command>" <file>');
	if (!existsSync(metricsPath(cwd))) throw new Refusal(`${METRICS} is missing: run init first`);
	const version = recordedHarnessVersion(readMetrics(cwd));
	if (version === undefined) throw new Refusal('the metrics file has no harnessVersion line: cannot tell whether the file belongs to the block');
	const target = acceptedTarget(cwd, file);
	if (changedSinceHarnessVersion(cwd, version).includes(target)) {
		throw new Refusal(`${file} changed since harnessVersion ${version}, so it belongs to the block: fix the failure instead of accepting it`);
	}
	appendRecordLines(metricsPath(cwd), [verifyAcceptLine(worktreeTree(cwd), command, file)]);
	return { code: 0, stdout: '', stderr: '' };
}
