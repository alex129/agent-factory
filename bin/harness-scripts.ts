import path from 'node:path';
import { isMap, parseDocument, visit } from 'yaml';

const CORE_SCRIPTS = new Set(['build', 'check', 'ctx', 'run-metrics', 'watch-run', 'review-consolidate', 'otel-receiver', 'diff-size', 'run-state']);
const BUNDLED_DIR = '.agent-factory/bin/';
const UPDATE_COMMAND = 'npx --yes github:alex129/agent-factory update';
const STEP_COMMAND = /^(?:pnpm|npm|yarn|bun)(?: run)? (harness:\S+)$/;

export type Scripts = Record<string, string>;

interface StepRange {
	start: number;
	end: number;
	command: string;
}

export function normalize(file: string) {
	return file.replace(/^\.\//, '');
}

function bundledName(token: string) {
	return token.endsWith('.mjs') && CORE_SCRIPTS.has(path.posix.basename(token, '.mjs')) ? path.posix.basename(token, '.mjs') : undefined;
}

function classify(command: string): { kind: 'remove' } | { kind: 'keep' } | { kind: 'rewrite'; command: string } {
	const tokens = command.trim().split(/\s+/);
	const runsBundled = tokens.some((token) => bundledName(token) !== undefined);
	const runsTests = tokens.includes('--test') || tokens.some((token) => /\.(test|spec)\./.test(token));
	if (runsTests && !runsBundled) return { kind: 'remove' };
	const match = command.match(/^node\s+(\S+)((?:\s[\s\S]*)?)$/);
	const [, script = '', rest = ''] = match ?? [];
	if (match !== null && !normalize(script).startsWith(BUNDLED_DIR)) {
		const name = bundledName(script);
		if (name !== undefined) return { kind: 'rewrite', command: `node ${BUNDLED_DIR}${name}.mjs${rest}` };
	}
	return { kind: 'keep' };
}

function addUpdateScript(scripts: Scripts) {
	const hasHarnessScript = scripts['harness:build'] !== undefined || scripts['harness:check'] !== undefined;
	if (!hasHarnessScript || scripts['harness:update'] !== undefined) return false;
	scripts['harness:update'] = UPDATE_COMMAND;
	return true;
}

export function editHarnessScripts(scripts: Scripts) {
	const removed: string[] = [];
	const replaced: string[] = [];
	const done: string[] = [];
	for (const [name, command] of Object.entries({ ...scripts })) {
		if (!name.startsWith('harness:')) continue;
		const action = classify(command);
		if (action.kind === 'keep') continue;
		replaced.push(command);
		if (action.kind === 'remove') {
			delete scripts[name];
			removed.push(name);
			done.push(`package.json: removed ${name}`);
		} else {
			scripts[name] = action.command;
			done.push(`package.json: rewrote ${name}`);
		}
	}
	const added = addUpdateScript(scripts);
	if (added) done.push('package.json: added harness:update');
	return { removed, replaced, done, changed: replaced.length > 0 || added };
}

export function pathTokens(command: string) {
	return command
		.split(/\s+/)
		.map((token) => token.replace(/^['"]|['"]$/g, ''))
		.filter((token) => token !== 'node' && !token.startsWith('-') && /[./]/.test(token) && !normalize(token).startsWith(BUNDLED_DIR));
}

export function globPattern(name: string) {
	return new RegExp(`^${name.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
}

function removableSteps(text: string, removed: string[]) {
	const ranges: StepRange[] = [];
	visit(parseDocument(text), {
		Seq(_key, seq) {
			for (const item of seq.items) {
				if (!isMap(item) || !item.range) continue;
				const command = item.get('run');
				const match = typeof command === 'string' ? command.trim().match(STEP_COMMAND) : null;
				if (match?.[1] !== undefined && removed.includes(match[1])) ranges.push({ start: item.range[0], end: item.range[2], command: match[0] });
			}
		},
	});
	return ranges;
}

export function withoutSteps(source: string, removed: string[]) {
	let text = source;
	const commands: string[] = [];
	for (const { start, end, command } of removableSteps(source, removed).sort((a, b) => b.start - a.start)) {
		const lineStart = text.lastIndexOf('\n', start - 1) + 1;
		const lineEnd = text[end - 1] !== '\n' && text[end] === '\n' ? end + 1 : end;
		text = text.slice(0, lineStart) + text.slice(lineEnd);
		commands.push(command);
	}
	return { text, commands };
}

export function ownedScriptNotes(scripts: Scripts, directories: string[]) {
	return Object.entries(scripts).flatMap(([name, command]) => {
		if (!name.startsWith('harness:') || command.includes(BUNDLED_DIR)) return [];
		const directory = directories.find((candidate) => command.includes(`${candidate}/`));
		if (directory === undefined) return [];
		return [`package.json: ${name} names ${directory}/ — to decide: replace it with a bundled script or delete the directory`];
	});
}

export function removedScriptNotes(name: string, hits: string[]) {
	const matcher = new RegExp(`${name}(?![\\w:-])`);
	return hits
		.filter((hit) => matcher.test(hit))
		.map((hit) => {
			const [file, line] = hit.split(':');
			return `${file}:${line} runs ${name}, which was removed — to decide: remove it or replace it with the bundled equivalent`;
		});
}

export function recordText(done: string[], toDecide: string[]) {
	const section = (lines: string[]) => (lines.length === 0 ? 'None' : lines.map((line) => `- ${line}`).join('\n'));
	return `## Done\n\n${section(done)}\n\n## To decide\n\n${section(toDecide)}\n`;
}
