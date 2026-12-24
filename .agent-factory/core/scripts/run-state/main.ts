import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { restore } from './archive.ts';
import { checkEnd } from './end-rule.ts';
import { entry } from './entry.ts';
import { appendRecordLines, metricsPath, readMetrics } from './files.ts';
import { currentBranch } from './git.ts';
import { init } from './init.ts';
import { applyOps } from './ops.ts';
import { checkRun, METRICS, RUNS } from './record.ts';
import { Refusal } from './refusal.ts';
import { checkReply, reply } from './replies.ts';
import type { CommandContext, CommandResult } from './types.ts';
import { verify, verifyAccept } from './verification.ts';

type Command = (args: string[], context: CommandContext) => CommandResult;

const outcome = (code: number, stderr = ''): CommandResult => ({ code, stdout: '', stderr: stderr && `${stderr}\n` });

function initCommand(args: string[], context: CommandContext): CommandResult {
	init(args, context);
	return { ...outcome(0), stdout: `wrote ${METRICS}\n` };
}

function checkRunCommand(_args: string[], { cwd }: CommandContext): CommandResult {
	if (!existsSync(metricsPath(cwd))) return outcome(2, `${METRICS} is missing`);
	const reason = checkRun(readMetrics(cwd), currentBranch(cwd));
	return reason ? outcome(2, reason) : outcome(0);
}

function checkEndCommand(_args: string[], { cwd }: CommandContext): CommandResult {
	const reason = checkEnd(readMetrics(cwd));
	return reason ? outcome(2, reason) : outcome(0);
}

function recordOps(ops: string[], { cwd, now }: CommandContext): CommandResult {
	const added = applyOps(readMetrics(cwd), ops, { now, cwd });
	mkdirSync(join(cwd, RUNS), { recursive: true });
	appendRecordLines(metricsPath(cwd), added);
	return outcome(0);
}

const COMMANDS: Record<string, Command> = {
	init: initCommand,
	'check-run': checkRunCommand,
	'check-end': checkEndCommand,
	'check-reply': checkReply,
	'verify-accept': verifyAccept,
	entry,
	reply,
	restore,
	verify,
};

export function main(argv: string[], context: CommandContext): CommandResult {
	try {
		if (argv.length === 0) throw new Refusal('no op given');
		const [command, ...args] = argv;
		return Object.hasOwn(COMMANDS, command) ? COMMANDS[command](args, context) : recordOps(argv, context);
	} catch (error) {
		if (error instanceof Refusal) return outcome(1, error.message);
		throw error;
	}
}
