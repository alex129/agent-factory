import { mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { attemptsOf, failedLine, launchLine, METRICS, REPLY_WORDS, replyCommandLine, replyWordOf } from '../run-state/record.ts';
import { halt } from './blocks.ts';
import { append, has, metrics, read, remove, write } from './io.ts';
import { launchFile } from './paths.ts';
import { once, ops } from './run-record.ts';
import { Stop } from './signals.ts';
import { REJECTED } from './text.ts';
import type { Launch, PreparedLaunch, Run, Step } from './types.ts';

const record = (run: Run) => (run.recordFile === undefined ? metrics(run) : read(run, run.recordFile));

export const resumed = (run: Run) => !/^plan start /m.test(metrics(run));

export const attempts = (run: Run, name: string) => attemptsOf(record(run), name);

const replyOf = (run: Run, name: string, report: string) => replyWordOf(record(run), name, report);

function recordLaunch(run: Run, name: string, attempt: number) {
	if (run.recordFile === undefined) return ops(run, `launch:${name}:${attempt}`);
	mkdirSync(dirname(join(run.cwd, run.recordFile)), { recursive: true });
	append(run, run.recordFile, `${launchLine(name, attempt)}\n`);
}

function adoptResumedReport(run: Run, name: string, report: string) {
	if (run.recordFile !== undefined || !resumed(run) || attempts(run, name) > 0) return;
	const word = read(run, report)
		.split('\n')[0]
		.match(/^Status: (\S+)\s*$/)?.[1];
	if (word === undefined || !REPLY_WORDS.includes(word)) return;
	recordLaunch(run, name, 1);
	ops(run, 'reply', report, word, '--record', METRICS);
}

export function status(run: Run, name: string, report: string): string {
	adoptResumedReport(run, name, report);
	if (!has(run, report)) return 'absent';
	const word = replyOf(run, name, report);
	return word === 'done' || word === 'blocked' ? word : 'absent';
}

const modifiedAt = (run: Run, path: string) => statSync(join(run.cwd, path), { throwIfNoEntry: false })?.mtimeMs ?? 0;

const spent = (run: Run, { name, report }: Launch) =>
	replyOf(run, name, report) !== undefined || modifiedAt(run, report) > modifiedAt(run, launchFile(name));

const failedAgain = (launch: Launch) =>
	new Stop(`sub-agent failed again: ${launch.name} left no report after one relaunch`, 'early', { failed: launch.name });

export function recordFailure(run: Run, stop: Stop) {
	if (stop.failed && run.recordFile === undefined) once(run, new RegExp(`^${failedLine(stop.failed)}$`, 'm'), `failed:${stop.failed}`);
}

function withKeptRejection(run: Run, name: string, text: string): string {
	const written = text.split('\n');
	const kept = read(run, launchFile(name))
		.split('\n')
		.find((line) => line.startsWith(REJECTED) && !written.includes(line));
	return kept === undefined ? text : `${text}\n${kept}`;
}

function prepare(run: Run, launch: Launch): PreparedLaunch {
	const last = attempts(run, launch.name);
	const repeated = last > 0 && !spent(run, launch);
	const text = launch.text().replace(/\n+$/, '');
	if (last === 0) {
		remove(run, launch.report);
		for (const path of launch.stale ?? []) remove(run, path);
	}
	const reply = replyCommandLine(launch.report, run.recordFile ?? METRICS);
	write(run, launchFile(launch.name), `${repeated ? withKeptRejection(run, launch.name, text) : text}\n${reply}\n`);
	if (!repeated) recordLaunch(run, launch.name, last + 1);
	return { role: launch.role, file: launchFile(launch.name), name: launch.name };
}

function isMissing(run: Run, launch: Launch): boolean {
	const state = status(run, launch.name, launch.report);
	if (state === 'blocked' && attempts(run, launch.name) < 2) remove(run, launch.report);
	if (state === 'blocked' && attempts(run, launch.name) >= 2) throw failedAgain(launch);
	return status(run, launch.name, launch.report) === 'absent';
}

export function launchMissing(run: Run, step: Step, launches: Launch[]) {
	const missing = launches.filter((launch) => isMissing(run, launch));
	if (missing.length === 0) return;
	const exhausted = missing.find((launch) => attempts(run, launch.name) >= 2 && spent(run, launch));
	if (exhausted) throw failedAgain(exhausted);
	halt(run, { ...step, launches: missing.map((launch) => prepare(run, launch)) });
}
