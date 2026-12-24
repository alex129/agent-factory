import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { metricsPath, readMetrics } from './files.ts';
import { isSafeSegment, recordedIssue, RUNS } from './record.ts';
import { Refusal } from './refusal.ts';
import type { CommandContext, CommandResult } from './types.ts';

const DONE = 'done';
const KEPT = ['explorations', DONE];

export function checkIssueSegment(issue: string) {
	if (!isSafeSegment(issue)) throw new Refusal(`issue "${issue}" cannot name a folder of ${RUNS}/${DONE}/`);
}

export function recordedArchive(cwd: string): string | null {
	if (!existsSync(metricsPath(cwd))) return null;
	const issue = recordedIssue(readMetrics(cwd)) ?? 'none';
	checkIssueSegment(issue);
	return issue;
}

function moveEntries(from: string, to: string, names: string[]) {
	for (const name of names) {
		rmSync(join(to, name), { recursive: true, force: true });
		renameSync(join(from, name), join(to, name));
	}
}

export function archiveRun(cwd: string, issue: string) {
	const directory = join(cwd, RUNS);
	const target = join(directory, DONE, issue);
	rmSync(target, { recursive: true, force: true });
	mkdirSync(target, { recursive: true });
	moveEntries(
		directory,
		target,
		readdirSync(directory).filter((name) => !KEPT.includes(name)),
	);
}

export function restore([issue = '']: string[], { cwd }: CommandContext): CommandResult {
	checkIssueSegment(issue);
	const directory = join(cwd, RUNS);
	const source = join(directory, DONE, issue);
	if (!existsSync(source)) throw new Refusal(`no archive of issue ${issue} in ${RUNS}/${DONE}/`);
	const current = recordedArchive(cwd);
	if (current === issue) throw new Refusal(`the current run record already is issue ${issue}`);
	if (current !== null) archiveRun(cwd, current);
	moveEntries(source, directory, readdirSync(source));
	rmdirSync(source);
	return { code: 0, stdout: `restored ${issue}\n`, stderr: '' };
}
