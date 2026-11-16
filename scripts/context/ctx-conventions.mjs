import { readFileSync } from 'node:fs';
import path from 'node:path';
import { escapeRegExp, HARNESS_ENVIRONMENT } from '../build.mjs';
import { loadProjectBinding } from '../project-binding.mjs';
import { UsageError } from './ctx-options.mjs';
import { isFile, section, textLines, withoutExtension } from './ctx-text.mjs';

const SECTION_HEADING = /^##\s+(.+?)\s*$/;
const SECTION_END = /^#{1,2}\s/;
const BACKTICK_TOKEN = /`([^`\n]+)`/g;
const HOOK_FILE = /^use[A-Z]/;
const HOOK_KEYWORD = 'hook';
const MIN_KEYWORD_LENGTH = 3;
const STOP_WORDS = new Set(['and', 'the', 'for', 'with', 'not', 'its', 'src']);
const MAX_RULE_LINES = 60;

export function environmentsOf(root) {
	return [...loadProjectBinding(root).environments, HARNESS_ENVIRONMENT];
}

export function environmentOf(root, id) {
	const environments = environmentsOf(root);
	const environment = environments.find((candidate) => candidate.id === id);
	if (environment === undefined) {
		throw new UsageError(`unknown environment ${id}; expected one of ${environments.map((candidate) => candidate.id).join(', ')}`);
	}
	return environment;
}

function conventionsFileOf(environment) {
	const name = environment.docs.conventions ?? environment.docs.read_in_full[0];
	return name === undefined ? null : path.posix.join(environment.docs.path, name);
}

function stemOf(word) {
	return word.replace(/ing$/, '').replace(/ies$/, 'y').replace(/s$/, '');
}

function keywordsOf(text) {
	return text
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.map(stemOf)
		.filter((word) => word.length >= MIN_KEYWORD_LENGTH && !STOP_WORDS.has(word));
}

function pathKeywords(file, environment) {
	const prefix = environment.paths.find((candidate) => file.startsWith(candidate));
	const relative = prefix === undefined ? file : file.slice(prefix.length);
	const name = path.posix.basename(relative);
	const keywords = new Set([...path.posix.dirname(relative).split('/'), withoutExtension(name)].flatMap(keywordsOf));
	if (HOOK_FILE.test(name)) keywords.add(HOOK_KEYWORD);
	return keywords;
}

function readConventions(root, docFile) {
	const absolute = path.join(root, docFile);
	if (!isFile(absolute)) throw new UsageError(`${docFile} does not exist`);
	return textLines(readFileSync(absolute, 'utf8'));
}

function documentSections(lines) {
	const sections = [];
	lines.forEach((text, index) => {
		const heading = SECTION_HEADING.exec(text);
		if (heading !== null) sections.push({ title: heading[1], lines: [], open: true });
		else if (SECTION_END.test(text) && sections.length > 0) sections.at(-1).open = false;
		else if (sections.length > 0 && sections.at(-1).open) sections.at(-1).lines.push({ number: index + 1, text });
	});
	return sections;
}

export function conventionsSections(root, environment, file) {
	const docFile = conventionsFileOf(environment);
	if (docFile === null) return [section(`## conventions ${environment.id}`, [`${environment.id} names no conventions doc`])];
	const keywords = pathKeywords(file, environment);
	const matching = documentSections(readConventions(root, docFile)).filter(({ title }) => keywordsOf(title).some((word) => keywords.has(word)));
	if (matching.length === 0) return [section(`## conventions ${environment.id}`, [`${docFile}: no section matches ${file}`])];
	return matching.map(({ title, lines }) =>
		section(
			`## conventions ${environment.id} › ${title}`,
			lines.filter(({ text }) => text.trim() !== '').map(({ number, text }) => `${docFile}:${number}: ${text}`),
		),
	);
}

function ruleTokensOf(line) {
	return [...line.matchAll(BACKTICK_TOKEN)].map((match) => match[1].trim()).filter((token) => token.length >= MIN_KEYWORD_LENGTH);
}

const mentions = (text, token) => new RegExp(`(?<![\\w-])${escapeRegExp(token)}(?![\\w-])`).test(text);

function addedTextByConventions(environments, codeLines) {
	const byConventions = new Map();
	for (const [file, lines] of codeLines) {
		for (const environment of environments.filter(({ paths }) => paths.some((prefix) => file.startsWith(prefix)))) {
			const docFile = conventionsFileOf(environment);
			if (docFile === null) continue;
			byConventions.set(docFile, [...(byConventions.get(docFile) ?? []), ...lines]);
		}
	}
	return byConventions;
}

export function ruleLines(root, codeLines) {
	const rules = [];
	for (const [docFile, lines] of addedTextByConventions(environmentsOf(root), codeLines)) {
		if (isFile(path.join(root, docFile))) {
			const text = lines.join('\n');
			readConventions(root, docFile).forEach((line, index) => {
				if (ruleTokensOf(line).some((token) => mentions(text, token))) rules.push(`${docFile}:${index + 1}: ${line}`);
			});
		}
	}
	if (rules.length <= MAX_RULE_LINES) return rules;
	return [...rules.slice(0, MAX_RULE_LINES), `… ${rules.length - MAX_RULE_LINES} more`];
}
