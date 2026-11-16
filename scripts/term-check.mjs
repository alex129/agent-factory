import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { PROCESS_SKILLS } from './build.mjs';
import { loadProjectBinding } from './project-binding.mjs';

export const TERM_CHECK_CONFIG_FILE = 'term-check.yaml';
const PROJECT_TERMS_FILE = 'harness/term-check.yaml';
export const ROLE_SOURCES_DIR = 'roles';
export const PROCESS_SKILL_SOURCES_DIR = 'skills';

const ROLE_SOURCE_EXTENSION = '.md';
const ROLE_MODE_SOURCES_DIR = 'modes';
const CORE_HOOK_SOURCES_DIR = 'hooks';
const CORE_SCRIPT_SOURCES_DIR = 'scripts';
const SCRIPT_TEST_SUFFIX = '.test.mjs';
const CORE_INSTRUCTIONS_FILE = 'instructions.md';
const BINDING_TOKEN = /\{\{project(?:-block)?:[^{}]*\}\}/g;
const PATH_CUT = /[*{<[…]/;
const COMMAND_CUT = /[<{…]/;
const COMMAND_SEPARATOR = /\s*&&\s*/;
const COMMAND_WORDS = new Set(['pnpm', 'npm', 'npx', 'node', 'cd', 'uv', 'pip', 'gh', 'git', 'prisma', 'docker', 'yarn']);
const FILTER_ARGUMENT = /(?:--filter[= ]|-F )([^\s<]\S*)/g;
const PACKAGE_NAME = /@[a-z0-9-]+\/[a-z0-9-]+/g;
const FILE_NAME = /^[\w.-]+\.[a-z]+$/;
const URL_PREFIX = /^[a-z]+:\/\//;
const WORD_CHAR = /\w/;
const CAPITALS_WORD_CHAR = /[A-Za-z0-9]/;
const PATH_CHAR = /[\w./@~-]/;
const MIN_TERM_LENGTH = 3;
const FILTER_SPELLINGS = ['--filter ', '--filter=', '-F '];
const SCALAR_TERM_KEYS = [
	'product.name',
	'product.agents_title',
	'product.per_developer_connectors',
	'tracker.name',
	'tracker.issue_prefix',
	'tracker.branch_prefix',
	'tracker.team',
	'tracker.connector',
	'tracker.backlog',
	'ci.forge',
	'ci.forge_connector',
	'ci.service',
	'ci.ui_evidence',
	'ci.nightly_failures',
	'migrations.tool',
	'migrations.codec',
	'migrations.applied_table',
	'migrations.migrate_command',
	'reports.language_name',
	'reports.sections',
	'reports.texts',
	'reports.notifications',
	'reports.none',
	'reports.no_learnings',
	'reports.not_assessed',
	'telemetry.receiver_id',
];
const LOWERCASE_TERM_KEYS = ['product.name'];

function asStringList(value, key) {
	if (value === undefined || value === null) return [];
	if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
		throw new Error(`${TERM_CHECK_CONFIG_FILE}: "${key}" must be a list of strings`);
	}
	return value;
}

export function parseTermCheckConfig(text) {
	const config = parseYaml(text) ?? {};
	if (typeof config !== 'object' || Array.isArray(config)) throw new Error(`${TERM_CHECK_CONFIG_FILE}: must be a mapping`);
	return { terms: asStringList(config.terms, 'terms'), allow: asStringList(config.allow, 'allow') };
}

export function loadTermCheckConfig(repoRoot) {
	const file = path.join(repoRoot, TERM_CHECK_CONFIG_FILE);
	if (!fs.existsSync(file)) throw new Error(`${TERM_CHECK_CONFIG_FILE} does not exist under ${repoRoot}`);
	return parseTermCheckConfig(fs.readFileSync(file, 'utf8'));
}

function scalarLeaves(value) {
	if (typeof value === 'string') return [value];
	if (typeof value === 'number' || typeof value === 'boolean') return [];
	if (Array.isArray(value)) return value.flatMap(scalarLeaves);
	if (value !== null && typeof value === 'object') return Object.values(value).flatMap(scalarLeaves);
	return [];
}

function valueAt(binding, dottedKey) {
	return dottedKey.split('.').reduce((value, segment) => (value !== null && typeof value === 'object' ? value[segment] : undefined), binding);
}

function isPathLike(value) {
	return !/\s/.test(value) && (value.includes('/') || FILE_NAME.test(value)) && !value.startsWith('`') && !value.startsWith('<');
}

function isSpecificPath(term) {
	return FILE_NAME.test(term) || term.replace(/\/$/, '').includes('/');
}

function pathTerm(value) {
	if (URL_PREFIX.test(value)) return value;
	const cut = value.search(PATH_CUT);
	if (cut === -1) return value;
	const prefix = value.slice(0, cut);
	return prefix.slice(0, prefix.lastIndexOf('/') + 1);
}

function isCommandLike(value) {
	return COMMAND_WORDS.has(value.split(' ')[0]) && value.trim().includes(' ') && !value.includes('\n');
}

function commandTerms(value) {
	return value.split(COMMAND_SEPARATOR).flatMap((part) => {
		const cut = part.search(COMMAND_CUT);
		const command = (cut === -1 ? part : part.slice(0, cut)).trim();
		return command.includes(' ') ? [command] : [];
	});
}

function filterTerms(value) {
	return [...value.matchAll(FILTER_ARGUMENT)].flatMap((match) => FILTER_SPELLINGS.map((spelling) => `${spelling}${match[1]}`));
}

function scalarTerm(value) {
	const cut = value.search(COMMAND_CUT);
	return (cut === -1 ? value : value.slice(0, cut)).trim();
}

function bindingTerms(binding) {
	const leaves = scalarLeaves(binding);
	const paths = leaves.filter(isPathLike).map(pathTerm).filter(isSpecificPath);
	const commands = leaves.filter(isCommandLike).flatMap(commandTerms);
	const filters = leaves.flatMap(filterTerms);
	const environmentFilters = (binding.environments ?? []).flatMap((environment) =>
		FILTER_SPELLINGS.map((spelling) => `${spelling}${environment.id}`),
	);
	const packages = leaves.flatMap((leaf) => leaf.match(PACKAGE_NAME) ?? []);
	const scalars = SCALAR_TERM_KEYS.flatMap((key) => scalarLeaves(valueAt(binding, key)).map(scalarTerm));
	const lowercase = LOWERCASE_TERM_KEYS.flatMap((key) => scalarLeaves(valueAt(binding, key)).map((value) => value.toLowerCase()));
	return [...paths, ...commands, ...filters, ...environmentFilters, ...packages, ...scalars, ...lowercase];
}

export function deriveTerms(binding, config) {
	const allowed = new Set(config.allow);
	const terms = [...bindingTerms(binding), ...config.terms].filter((term) => term.length >= MIN_TERM_LENGTH && !allowed.has(term));
	return [...new Set(terms)].sort((first, second) => second.length - first.length || first.localeCompare(second));
}

function blankOut(text, pattern) {
	return text.replace(pattern, (match) => ' '.repeat(match.length));
}

function isPathTerm(term) {
	return term.includes('/');
}

function startsCleanly(line, index, term) {
	if (index === 0) return true;
	const before = line[index - 1];
	if (isPathTerm(term)) return !PATH_CHAR.test(before);
	return !(WORD_CHAR.test(term[0]) && WORD_CHAR.test(before));
}

function endsCleanly(line, end, term) {
	if (end >= line.length) return true;
	return !(WORD_CHAR.test(term[term.length - 1]) && WORD_CHAR.test(line[end]));
}

function occurrences(line, needle) {
	const found = [];
	for (let index = line.indexOf(needle); index !== -1; index = line.indexOf(needle, index + 1)) {
		found.push({ start: index, end: index + needle.length });
	}
	return found;
}

function covers(spans, span) {
	return spans.some((other) => other.start <= span.start && span.end <= other.end);
}

function isCapitalsEdge(line, index) {
	return index < 0 || index >= line.length || !CAPITALS_WORD_CHAR.test(line[index]);
}

function capitalsSpans(line, term) {
	const capitals = term.toUpperCase();
	if (isPathTerm(term) || capitals === term) return [];
	return occurrences(line, capitals).filter((span) => isCapitalsEdge(line, span.start - 1) && isCapitalsEdge(line, span.end));
}

function termSpans(line, term) {
	const spans = occurrences(line, term).filter((span) => startsCleanly(line, span.start, term) && endsCleanly(line, span.end, term));
	return [...spans, ...capitalsSpans(line, term)];
}

function lineFindings(line, terms, allow) {
	const allowedSpans = allow.flatMap((entry) => occurrences(line, entry));
	const reported = [];
	const found = [];
	for (const term of terms) {
		const spans = termSpans(line, term).filter((span) => !covers(allowedSpans, span) && !covers(reported, span));
		if (spans.length === 0) continue;
		reported.push(...spans);
		found.push(term);
	}
	return found;
}

export function scanText(text, file, terms, allow) {
	const orderedTerms = [...terms].sort((first, second) => second.length - first.length);
	return blankOut(text, BINDING_TOKEN)
		.split('\n')
		.flatMap((line, index) => lineFindings(line, orderedTerms, allow).map((term) => ({ file, line: index + 1, term })));
}

function filesUnder(repoRoot, relativeDir) {
	const absolute = path.join(repoRoot, relativeDir);
	if (!fs.existsSync(absolute)) return [];
	return fs
		.readdirSync(absolute, { withFileTypes: true })
		.sort((first, second) => first.name.localeCompare(second.name))
		.flatMap((entry) => {
			const relative = `${relativeDir}/${entry.name}`;
			if (entry.isDirectory()) return filesUnder(repoRoot, relative);
			return entry.isFile() ? [relative] : [];
		});
}

function roleSources(repoRoot) {
	const absolute = path.join(repoRoot, ROLE_SOURCES_DIR);
	if (!fs.existsSync(absolute)) return [];
	const roles = fs
		.readdirSync(absolute, { withFileTypes: true })
		.filter((entry) => entry.isFile() && entry.name.endsWith(ROLE_SOURCE_EXTENSION))
		.map((entry) => `${ROLE_SOURCES_DIR}/${entry.name}`)
		.sort();
	const modes = filesUnder(repoRoot, ROLE_MODE_SOURCES_DIR).filter((file) => file.endsWith(ROLE_SOURCE_EXTENSION));
	return [...roles, ...modes];
}

export function listScannedSources(repoRoot) {
	const skills = PROCESS_SKILLS.flatMap((skill) => filesUnder(repoRoot, `${PROCESS_SKILL_SOURCES_DIR}/${skill}`));
	const hooks = filesUnder(repoRoot, CORE_HOOK_SOURCES_DIR);
	const scripts = filesUnder(repoRoot, CORE_SCRIPT_SOURCES_DIR).filter((file) => !file.endsWith(SCRIPT_TEST_SUFFIX));
	const instructions = fs.existsSync(path.join(repoRoot, CORE_INSTRUCTIONS_FILE)) ? [CORE_INSTRUCTIONS_FILE] : [];
	return [...roleSources(repoRoot), ...skills, ...hooks, ...scripts, ...instructions];
}

function loadProjectTermCheckConfig(projectRoot) {
	const file = path.join(projectRoot, PROJECT_TERMS_FILE);
	if (!fs.existsSync(file)) return { terms: [], allow: [] };
	return parseTermCheckConfig(fs.readFileSync(file, 'utf8'));
}

export function runTermCheck(projectRoot, coreRoot = projectRoot) {
	const coreConfig = loadTermCheckConfig(coreRoot);
	const projectConfig = loadProjectTermCheckConfig(projectRoot);
	const config = { terms: [...coreConfig.terms, ...projectConfig.terms], allow: [...coreConfig.allow, ...projectConfig.allow] };
	const terms = deriveTerms(loadProjectBinding(projectRoot), config);
	return listScannedSources(coreRoot).flatMap((file) => {
		const text = fs.readFileSync(path.join(coreRoot, file), 'utf8');
		return scanText(text, file, terms, config.allow);
	});
}

export function formatTermFinding({ file, line, term }) {
	return `${file}:${line} ${term}`;
}
