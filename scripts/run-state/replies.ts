import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendRecordLines, readText, repositoryPath } from './files.ts';
import { declaredReply, hasReplyAfterLaunch, REPLY_WORDS, RUNS, replyLine } from './record.ts';
import { Refusal } from './refusal.ts';
import type { CommandContext, CommandResult } from './types.ts';

function runFile(cwd: string, path: string, label: string): string {
	const file = repositoryPath(cwd, path);
	if (!file.startsWith(`${RUNS}/`) || !file.endsWith('.md') || !existsSync(join(cwd, file))) {
		throw new Refusal(`${label} "${path}" is not an existing .md file under ${RUNS}/`);
	}
	return file;
}

function writeStatus(file: string, word: string) {
	const lines = readFileSync(file, 'utf8').split('\n');
	lines.splice(0, lines[0].startsWith('Status: ') ? 1 : 0, `Status: ${word}`);
	writeFileSync(file, lines.join('\n'));
}

export function reply(args: string[], { cwd }: CommandContext): CommandResult {
	const [path, word, flag, record] = args;
	const recorded = args.length === 4 && flag === '--record';
	if (args.length !== 2 && !recorded) throw new Refusal('reply needs <report path> <word> [--record <record file>]');
	if (!REPLY_WORDS.includes(word)) throw new Refusal(`reply word "${word}" is not one of ${REPLY_WORDS.join('|')}`);
	const report = runFile(cwd, path, 'report');
	const recordFile = recorded ? runFile(cwd, record, 'record') : null;
	writeStatus(join(cwd, report), word);
	if (recordFile !== null) appendRecordLines(join(cwd, recordFile), [replyLine(report, word)]);
	return { code: 0, stdout: '', stderr: '' };
}

function unrecordedReply(cwd: string, launchName: string, report: string, word: string): string | null {
	const declared = declaredReply(readFileSync(join(cwd, RUNS, `launch_${launchName}.md`), 'utf8'));
	if (declared?.report !== report) return null;
	const { record } = declared;
	if (hasReplyAfterLaunch(readText(join(cwd, record)), launchName, replyLine(report, word))) return null;
	return `${record} holds no \`${replyLine(report, word)}\` after the last launch of ${launchName}: run the \`Reply:\` command of ${RUNS}/launch_${launchName}.md`;
}

function launchNames(cwd: string): string[] {
	const directory = join(cwd, RUNS);
	const files = existsSync(directory) ? readdirSync(directory) : [];
	return files.flatMap((name) => name.match(/^launch_(.+)\.md$/)?.[1] ?? []);
}

export function checkReply(args: string[], { cwd }: CommandContext): CommandResult {
	const [path, word] = args;
	if (args.length !== 2) throw new Refusal('check-reply needs <report path> <word>');
	const report = repositoryPath(cwd, path);
	const reason = launchNames(cwd)
		.map((name) => unrecordedReply(cwd, name, report, word))
		.find(Boolean);
	return reason ? { code: 2, stdout: '', stderr: `${reason}\n` } : { code: 0, stdout: '', stderr: '' };
}
