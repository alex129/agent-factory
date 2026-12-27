import { dirname, resolve } from 'node:path';
import { loadRepositoryBinding, resolveProjectKey } from '../project-binding.ts';
import { agentContextUsage, registeredEntries } from '../run-metrics-block.ts';
import {
	CONTEXT_COMMAND,
	ENTRIES_COMMAND,
	EXIT_FAILURE,
	EXIT_OK,
	EXIT_USAGE,
	FLAG_PREFIX,
	readEventsLog,
	readOptionalText,
	THRESHOLD_FLAG,
	USAGE,
} from './cli.ts';
import type { Output } from './types.ts';

const ENTRIES_OPERANDS = 2;
const CONTEXT_OPERANDS = 2;
const DEFAULT_CONTEXT_THRESHOLD = 350_000;
const INTEGER_ARGUMENT = /^\d+$/;

function parseContextArgs(args: string[]) {
	const operands: string[] = [];
	let threshold = DEFAULT_CONTEXT_THRESHOLD;
	for (let index = 0; index < args.length; index++) {
		const argument = args[index] as string;
		if (argument === THRESHOLD_FLAG) {
			const value = args[++index];
			if (!INTEGER_ARGUMENT.test(value ?? '')) return null;
			threshold = Number(value);
		} else if (argument.startsWith(FLAG_PREFIX)) return null;
		else operands.push(argument);
	}
	return operands.length === CONTEXT_OPERANDS ? { operands: operands as [string, string], threshold } : null;
}

export function runContext(args: string[], { stdout, stderr }: Output) {
	const parsed = parseContextArgs(args);
	if (parsed === null) {
		stderr.write(`run-metrics: ${CONTEXT_COMMAND} takes an events log, an agent id and optionally ${THRESHOLD_FLAG} <n>\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const [log, agentId] = parsed.operands;
	stdout.write(`${JSON.stringify(agentContextUsage({ events: readEventsLog(log), agentId, threshold: parsed.threshold }))}\n`);
	return EXIT_OK;
}

function entriesHeadings(binding: unknown) {
	return {
		doubts: { heading: '## Doubts', kind: 'doubt' },
		decisions: { heading: '## Decisions', kind: 'decision' },
		'follow-ups': { heading: `## ${resolveProjectKey(binding, 'reports.sections.follow_ups')}`, kind: 'followup' },
	};
}

const failure = (message: string) => ({ code: EXIT_FAILURE, text: `run-metrics: ${message}\n` });

function entryBodies(root: string, metricsFile: string, metricsText: string, kind: string) {
	const open = registeredEntries(metricsText).filter((entry) => entry.kind === kind && (kind === 'decision' || !entry.closed));
	const bodies: { text: string; whatChange: boolean }[] = [];
	for (const { id } of open) {
		const text = readOptionalText(resolve(root, dirname(metricsFile), `entry_${id}.md`));
		if (text === null) return { missing: id };
		bodies.push({ text: text.trimEnd(), whatChange: kind === 'doubt' && (text.split('\n')[0] as string).includes('what-change') });
	}
	return { ordered: [...bodies.filter(({ whatChange }) => whatChange), ...bodies.filter(({ whatChange }) => !whatChange)] };
}

export function entriesResult(root: string, binding: unknown, metricsFile: string, operand: string): { code: number; text: string } {
	const headings = entriesHeadings(binding);
	if (!Object.hasOwn(headings, operand)) return failure(`unknown ${ENTRIES_COMMAND} operand "${operand}": use doubts, decisions or follow-ups`);
	const metricsText = readOptionalText(resolve(root, metricsFile));
	if (metricsText === null) return failure(`could not read the metrics file ${metricsFile}`);
	const { heading, kind } = headings[operand as keyof typeof headings];
	const { ordered, missing } = entryBodies(root, metricsFile, metricsText, kind);
	if (ordered === undefined) return failure(`missing entry file entry_${missing}.md next to ${metricsFile}`);
	const body = ordered.length === 0 ? resolveProjectKey(binding, 'reports.none') : ordered.map(({ text }) => text).join('\n\n');
	return { code: EXIT_OK, text: `${heading}\n\n${body}\n` };
}

export function runEntries(args: string[], { stdout, stderr }: Output) {
	if (args.length !== ENTRIES_OPERANDS) {
		stderr.write(`run-metrics: ${ENTRIES_COMMAND} takes a metrics file and one of doubts, decisions, follow-ups\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const [metricsFile, operand] = args as [string, string];
	const { code, text } = entriesResult(process.cwd(), loadRepositoryBinding(), metricsFile, operand);
	(code === EXIT_OK ? stdout : stderr).write(text);
	return code;
}
