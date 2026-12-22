import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isMap, parseDocument, visit } from 'yaml';
import { gitGrep } from '../scripts/context/ctx-git.mjs';

const CORE_SCRIPTS = new Set(['build', 'check', 'ctx', 'run-metrics', 'watch-run', 'review-consolidate', 'otel-receiver', 'diff-size', 'run-state']);
const BUNDLED_DIR = '.agent-factory/bin/';
const UPDATE_COMMAND = 'npx --yes github:alex129/agent-factory update';
const RECORD_FILE = '.agent-factory/previous/harness-cleanup.md';
const STEP_COMMAND = /^(?:pnpm|npm|yarn|bun)(?: run)? (harness:\S+)$/;

function normalize(file) {
	return file.replace(/^\.\//, '');
}

function git(projectRoot, args) {
	return spawnSync('git', args, { cwd: projectRoot, encoding: 'utf8' });
}

function isGitRepository(projectRoot) {
	return git(projectRoot, ['rev-parse', '--is-inside-work-tree']).status === 0;
}

function bundledName(token) {
	return token.endsWith('.mjs') && CORE_SCRIPTS.has(path.posix.basename(token, '.mjs')) ? path.posix.basename(token, '.mjs') : undefined;
}

function classify(command) {
	const tokens = command.trim().split(/\s+/);
	const runsBundled = tokens.some((token) => bundledName(token) !== undefined);
	const runsTests = tokens.includes('--test') || tokens.some((token) => /\.(test|spec)\./.test(token));
	if (runsTests && !runsBundled) return { kind: 'remove' };
	const match = command.match(/^node\s+(\S+)((?:\s[\s\S]*)?)$/);
	if (match !== null && !normalize(match[1]).startsWith(BUNDLED_DIR)) {
		const name = bundledName(match[1]);
		if (name !== undefined) return { kind: 'rewrite', command: `node ${BUNDLED_DIR}${name}.mjs${match[2]}` };
	}
	return { kind: 'keep' };
}

function expandPath(projectRoot, token) {
	const relative = normalize(token);
	if (!relative.includes('*')) return existsSync(path.join(projectRoot, relative)) ? [relative] : [];
	const directory = path.posix.dirname(relative);
	const pattern = new RegExp(
		`^${path.posix
			.basename(relative)
			.replace(/[.+^${}()|[\]\\]/g, '\\$&')
			.replace(/\*/g, '.*')}$`,
	);
	const absolute = path.join(projectRoot, directory);
	if (!existsSync(absolute)) return [];
	return readdirSync(absolute, { withFileTypes: true })
		.filter((entry) => entry.isFile() && pattern.test(entry.name))
		.map((entry) => path.posix.join(directory, entry.name));
}

function filesOf(projectRoot, command) {
	return command
		.split(/\s+/)
		.map((token) => token.replace(/^['"]|['"]$/g, ''))
		.filter((token) => token !== 'node' && !token.startsWith('-') && /[./]/.test(token) && !normalize(token).startsWith(BUNDLED_DIR))
		.flatMap((token) => expandPath(projectRoot, token));
}

function readManifest(projectRoot) {
	const file = path.join(projectRoot, 'package.json');
	if (!existsSync(file)) return undefined;
	const text = readFileSync(file, 'utf8');
	const indent = text.match(/^\{\r?\n([ \t]+)"/)?.[1] ?? '\t';
	return { file, manifest: JSON.parse(text), indent, trailingNewline: text.endsWith('\n') };
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function editManifest(projectRoot, done) {
	const loaded = readManifest(projectRoot);
	const result = { removed: [], rewritten: [], files: [], remaining: {} };
	const scripts = loaded?.manifest.scripts;
	if (scripts === undefined) return result;
	for (const [name, command] of Object.entries({ ...scripts })) {
		if (!name.startsWith('harness:')) continue;
		const action = classify(command);
		if (action.kind === 'keep') continue;
		result.files.push(...filesOf(projectRoot, command));
		if (action.kind === 'remove') {
			delete scripts[name];
			result.removed.push(name);
			done.push(`package.json: removed ${name}`);
		} else {
			scripts[name] = action.command;
			result.rewritten.push(name);
			done.push(`package.json: rewrote ${name}`);
		}
	}
	let added = false;
	if ((scripts['harness:build'] !== undefined || scripts['harness:check'] !== undefined) && scripts['harness:update'] === undefined) {
		scripts['harness:update'] = UPDATE_COMMAND;
		added = true;
		done.push('package.json: added harness:update');
	}
	if (result.removed.length > 0 || result.rewritten.length > 0 || added) {
		writeFileSync(loaded.file, JSON.stringify(loaded.manifest, null, loaded.indent) + (loaded.trailingNewline ? '\n' : ''));
	}
	result.remaining = scripts;
	return result;
}

function removableSteps(text, removed) {
	const ranges = [];
	visit(parseDocument(text), {
		Seq(_key, seq) {
			for (const item of seq.items) {
				if (!isMap(item) || item.range === undefined) continue;
				const command = item.get('run');
				const match = typeof command === 'string' ? command.trim().match(STEP_COMMAND) : null;
				if (match !== null && removed.includes(match[1])) ranges.push({ start: item.range[0], end: item.range[2], command: command.trim() });
			}
		},
	});
	return ranges;
}

function editWorkflows(projectRoot, removed, done) {
	const directory = path.join(projectRoot, '.github', 'workflows');
	if (removed.length === 0 || !existsSync(directory)) return;
	for (const name of readdirSync(directory).filter((file) => /\.ya?ml$/.test(file))) {
		const file = path.join(directory, name);
		let text = readFileSync(file, 'utf8');
		const ranges = removableSteps(text, removed).sort((a, b) => b.start - a.start);
		for (const { start, end, command } of ranges) {
			const lineStart = text.lastIndexOf('\n', start - 1) + 1;
			const lineEnd = text[end - 1] !== '\n' && text[end] === '\n' ? end + 1 : end;
			text = text.slice(0, lineStart) + text.slice(lineEnd);
			done.push(`.github/workflows/${name}: removed step ${command}`);
		}
		if (ranges.length > 0) writeFileSync(file, text);
	}
}

function referencesTo(projectRoot, pattern, flags) {
	return gitGrep(projectRoot, [...flags, '--untracked', '--exclude-standard', '-F', pattern, '--', ':!.agent-factory'])
		.split('\n')
		.filter(Boolean);
}

function deleteFiles(projectRoot, candidates, done, toDecide) {
	const inRepository = isGitRepository(projectRoot);
	const unique = [...new Set(candidates)];
	const deleted = [];
	for (const file of unique) {
		if (!inRepository) {
			toDecide.push(`${file} — to decide: not deleted outside a git repository, delete it when nothing references it`);
			continue;
		}
		let referrers;
		try {
			referrers = referencesTo(projectRoot, file, ['-l']).filter((other) => !unique.includes(other));
		} catch (error) {
			toDecide.push(`${file} — to decide: reference check failed (${error.message}), delete it when nothing references it`);
			continue;
		}
		if (referrers.length > 0) {
			toDecide.push(`${file} — to decide: still referenced by ${referrers.join(', ')}, update the references and delete it`);
			continue;
		}
		rmSync(path.join(projectRoot, file), { force: true });
		deleted.push(file);
		done.push(`deleted ${file}`);
	}
	for (const file of deleted) {
		let directory = path.dirname(file);
		while (directory !== '.' && existsSync(path.join(projectRoot, directory)) && readdirSync(path.join(projectRoot, directory)).length === 0) {
			rmdirSync(path.join(projectRoot, directory));
			directory = path.dirname(directory);
		}
	}
}

function listOwnedScripts(remaining, directories, toDecide) {
	for (const [name, command] of Object.entries(remaining)) {
		if (!name.startsWith('harness:') || command.includes(BUNDLED_DIR)) continue;
		const directory = directories.find((candidate) => command.includes(`${candidate}/`));
		if (directory !== undefined)
			toDecide.push(`package.json: ${name} names ${directory}/ — to decide: replace it with a bundled script or delete the directory`);
	}
}

function listReferences(projectRoot, removed, toDecide) {
	for (const name of removed) {
		const matcher = new RegExp(`${name}(?![\\w:-])`);
		let hits;
		try {
			hits = referencesTo(projectRoot, name, ['-n']);
		} catch (error) {
			toDecide.push(`${name} — to decide: reference check failed (${error.message}), search the project for the removed script`);
			continue;
		}
		for (const hit of hits) {
			if (matcher.test(hit)) {
				const [file, line] = hit.split(':');
				toDecide.push(`${file}:${line} runs ${name}, which was removed — to decide: remove it or replace it with the bundled equivalent`);
			}
		}
	}
}

function writeRecord(projectRoot, done, toDecide) {
	const section = (lines) => (lines.length === 0 ? 'None' : lines.map((line) => `- ${line}`).join('\n'));
	const file = path.join(projectRoot, RECORD_FILE);
	if (done.length === 0 && toDecide.length === 0 && existsSync(file)) return;
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `## Done\n\n${section(done)}\n\n## To decide\n\n${section(toDecide)}\n`);
}

export function cleanupOldHarness({ projectRoot }) {
	const done = [];
	const toDecide = [];
	const edit = editManifest(projectRoot, done);
	editWorkflows(projectRoot, edit.removed, done);
	const directories = [...new Set(edit.files.map((file) => path.posix.dirname(file)).filter((directory) => directory !== '.'))];
	deleteFiles(projectRoot, edit.files, done, toDecide);
	listOwnedScripts(edit.remaining, directories, toDecide);
	if (isGitRepository(projectRoot)) listReferences(projectRoot, edit.removed, toDecide);
	writeRecord(projectRoot, done, toDecide);
	return { done, toDecide };
}
