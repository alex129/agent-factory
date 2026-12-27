import { dirname, join } from 'node:path';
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
import type { Output, Writer } from './types.ts';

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

function entryBodies(metricsFile: string, metricsText: string, kind: string, stderr: Writer) {
	const open = registeredEntries(metricsText).filter((entry) => entry.kind === kind && (kind === 'decision' || !entry.closed));
	const bodies: { text: string; whatChange: boolean }[] = [];
	for (const { id } of open) {
		const text = readOptionalText(join(dirname(metricsFile), `entry_${id}.md`));
		if (text === null) {
			stderr.write(`run-metrics: missing entry file entry_${id}.md next to ${metricsFile}\n`);
			return null;
		}
		bodies.push({ text: text.trimEnd(), whatChange: kind === 'doubt' && (text.split('\n')[0] as string).includes('what-change') });
	}
	return [...bodies.filter(({ whatChange }) => whatChange), ...bodies.filter(({ whatChange }) => !whatChange)];
}

export function entriesResult(_root: string, _binding: unknown, _metricsFile: string, _operand: string): { code: number; text: string } {
	throw new Error('not implemented: entriesResult');
}

export function runEntries(args: string[], { stdout, stderr }: Output) {
	if (args.length !== ENTRIES_OPERANDS) {
		stderr.write(`run-metrics: ${ENTRIES_COMMAND} takes a metrics file and one of doubts, decisions, follow-ups\n${USAGE}\n`);
		return EXIT_USAGE;
	}
	const [metricsFile, operand] = args as [string, string];
	const binding = loadRepositoryBinding();
	const headings = entriesHeadings(binding);
	if (!Object.hasOwn(headings, operand)) {
		stderr.write(`run-metrics: unknown ${ENTRIES_COMMAND} operand "${operand}": use doubts, decisions or follow-ups\n`);
		return EXIT_FAILURE;
	}
	const metricsText = readOptionalText(metricsFile);
	if (metricsText === null) {
		stderr.write(`run-metrics: could not read the metrics file ${metricsFile}\n`);
		return EXIT_FAILURE;
	}
	const { heading, kind } = headings[operand as keyof typeof headings];
	const ordered = entryBodies(metricsFile, metricsText, kind, stderr);
	if (ordered === null) return EXIT_FAILURE;
	const body = ordered.length === 0 ? resolveProjectKey(binding, 'reports.none') : ordered.map(({ text }) => text).join('\n\n');
	stdout.write(`${heading}\n\n${body}\n`);
	return EXIT_OK;
}
