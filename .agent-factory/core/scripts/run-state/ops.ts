import { recordedConventions } from '../../hooks/lib/run-record.ts';
import { endRule, verificationRule } from './end-rule.ts';
import { headSha } from './git.ts';
import {
	acceptLine,
	closedIds,
	closeLine,
	endLine,
	failedLine,
	isSingleWord,
	latestCounter,
	launchLine,
	registeredIds,
	stamp,
	withNewline,
} from './record.ts';
import { Refusal } from './refusal.ts';
import { worktreeTree } from './tree.ts';
import type { Clock } from './types.ts';

type OpContext = Clock & { op: string; text: string };

type Rule = [RegExp, (groups: string[], context: OpContext) => string | undefined];

const PHASES = ['plan', 'implement', 'verify', 'review', 'deliver', 'ci'];
const COUNTERS = ['fixRounds', 'verificationFailures'];
const CLOSE_REASONS: Record<string, string[]> = { q: ['answered', 'resolved'], f: ['fixed'] };
const BATCH_PHASES = ['contract', 'contract-fix', 'red', 'red-fix', 'green', 'close', 'fix', 'fix-tests'];

function closeOp([id, reason]: string[], { op, text }: OpContext) {
	if (!registeredIds(text).includes(id)) throw new Refusal(`unknown id "${id}" in op "${op}"`);
	if (closedIds(text).includes(id)) throw new Refusal(`id "${id}" in op "${op}" is already closed`);
	if (!CLOSE_REASONS[id[0]]?.includes(reason)) throw new Refusal(`reason "${reason}" in op "${op}" is not allowed for ${id}`);
	return closeLine(id, reason);
}

function batchOp([batch]: string[], { op, text, cwd }: OpContext) {
	if (!BATCH_PHASES.includes(batch)) throw new Refusal(`unknown batch phase "${batch}" in op "${op}"`);
	const sha = headSha(cwd);
	if (sha === null) throw new Refusal(`op "${op}" needs a commit: HEAD cannot be read`);
	if ([...text.matchAll(/^batch \S+ (\S+)\s*$/gm)].some((match) => match[1] === sha))
		throw new Refusal(`commit ${sha} in op "${op}" is already recorded`);
	return `batch ${batch} ${sha}`;
}

function phaseOp([phase, edge]: string[], { op, now }: OpContext) {
	if (!PHASES.includes(phase)) throw new Refusal(`unknown phase "${phase}" in op "${op}"`);
	return `${phase} ${edge} ${stamp(now)}`;
}

function roundOp([round, kind]: string[], { op, now }: OpContext) {
	if (kind !== 'first' && kind !== 'fix') throw new Refusal(`unknown round kind "${kind}" in op "${op}"`);
	return `round ${round} ${kind} start ${stamp(now)}`;
}

function incrementOp([counter]: string[], { op, text }: OpContext) {
	if (!COUNTERS.includes(counter)) throw new Refusal(`unknown counter "${counter}" in op "${op}"`);
	return `${counter} ${latestCounter(text, counter) + 1}`;
}

function endOp(value: string, { text, cwd }: OpContext) {
	const reason = endRule(text, value) ?? (value === 'approved' ? verificationRule(text, worktreeTree(cwd)) : null);
	if (reason) throw new Refusal(reason);
	return endLine(value);
}

function baseOp(value: string, op: string) {
	if (!isSingleWord(value)) throw new Refusal(`base value in op "${op}" needs a value with no whitespace`);
	return `base ${value}`;
}

function conventionsOp([value]: string[], { op, text }: OpContext) {
	const paths = value.split(',');
	if (paths.includes('')) throw new Refusal(`conventions value in op "${op}" holds an empty path`);
	if (!isSingleWord(value)) throw new Refusal(`conventions value in op "${op}" needs a value with no whitespace`);
	return `conventions ${[...new Set([...recordedConventions(text), ...paths])].join(',')}`;
}

function assignmentOp([key, value]: string[], context: OpContext) {
	if (key === 'base') return baseOp(value, context.op);
	if (COUNTERS.includes(key)) {
		if (!/^\d+$/.test(value)) throw new Refusal(`counter value "${value}" in op "${context.op}" is not an integer`);
		return `${key} ${Number(value)}`;
	}
	return key === 'end' ? endOp(value, context) : undefined;
}

const RULES: Rule[] = [
	[/^ci-handback$/, (_, { now }) => `ci handback ${stamp(now)}`],
	[/^close:(\w+):(\w+)$/, closeOp],
	[/^launch:([\w-]+):(\d+)$/, ([name, attempt]) => launchLine(name, attempt)],
	[/^accept:([\w-]+)$/, ([name]) => acceptLine(name)],
	[/^failed:([\w-]+)$/, ([name]) => failedLine(name)],
	[/^batch:([\w-]*)$/, batchOp],
	[/^(\w+):(start|end)$/, phaseOp],
	[/^round:(\d+):(\w+):start$/, roundOp],
	[/^(\w+)\+1$/, incrementOp],
	[/^conventions\+=([\s\S]*)$/, conventionsOp],
	[/^(\w+)=([\s\S]*)$/, assignmentOp],
];

function opLine(context: OpContext): string {
	for (const [pattern, build] of RULES) {
		const match = context.op.match(pattern);
		const line = match === null ? undefined : build(match.slice(1), context);
		if (line !== undefined) return line;
	}
	throw new Refusal(`unknown op "${context.op}"`);
}

export function applyOps(metricsText: string, ops: string[], { now, cwd }: Clock): string[] {
	let text = metricsText;
	const added: string[] = [];
	for (const op of ops) {
		const line = opLine({ op, text, now, cwd });
		added.push(line);
		text = `${withNewline(text)}${line}\n`;
	}
	return added;
}
