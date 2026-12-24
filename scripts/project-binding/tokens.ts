import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_TOKEN } from './constants.ts';
import { resolveProjectKey } from './project-keys.ts';

const PROJECT_SLOT_TOKEN = /\{\{project-slot:([a-z0-9-]+)\}\}/g;
const PROJECT_SLOT_LINE = /^\s*\{\{project-slot:([a-z0-9-]+)\}\}\s*$/;
const ANY_TOKEN = /\{\{[^{}]*\}\}/g;

export function renderProjectTokens(text: string, binding: unknown, file: string) {
	return text.replace(PROJECT_TOKEN, (token, dottedKey) => {
		let resolved: string;
		try {
			resolved = resolveProjectKey(binding, dottedKey);
		} catch (error) {
			throw new Error(`${file}: cannot resolve ${token}: ${(error as Error).message}`);
		}
		if (resolved === 'none') throw new Error(`${file}: {{project:${dottedKey}}} is none here: guard the line with {{project-if:${dottedKey}}}`);
		return resolved;
	});
}

export function leadingWhitespace(line: string) {
	return line.slice(0, line.length - line.trimStart().length);
}

export function indentBlock(block: string, indent: string) {
	if (indent === '') return block;
	return block
		.split('\n')
		.map((line) => (line === '' ? '' : `${indent}${line}`))
		.join('\n');
}

export function findUnresolvedTokens(text: string): string[] {
	return text.match(ANY_TOKEN) ?? [];
}

export function assertTokensResolved(text: string, file: string) {
	const tokens = findUnresolvedTokens(text);
	if (tokens.length > 0) throw new Error(`${file}: unresolved token(s) ${[...new Set(tokens)].join(', ')}`);
}

function readProjectSlot(slotsDir: string, name: string) {
	const file = path.join(slotsDir, `${name}.md`);
	return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\s+$/, '') : '';
}

export function renderProjectSlots(text: string, slotsDir: string, renderSlot: (slot: string, name: string) => string = (slot) => slot) {
	const read = (name: string) => {
		const slot = readProjectSlot(slotsDir, name);
		return slot === '' ? slot : renderSlot(slot, name);
	};
	return text
		.split('\n')
		.flatMap((line) => {
			const own = line.match(PROJECT_SLOT_LINE);
			if (own !== null) {
				const slot = read(own[1]);
				return slot === '' ? [] : [slot];
			}
			return [line.replace(PROJECT_SLOT_TOKEN, (_token, name) => read(name))];
		})
		.join('\n');
}
