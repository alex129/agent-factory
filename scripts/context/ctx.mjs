import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { isNonEmptyString, repositoryRoot } from '../../../harness/hooks/lib/approval-log.mjs';
import { CTX_EVENT, usageLogPath } from '../../../harness/hooks/lib/usage-log.mjs';
import { HARNESS_ENVIRONMENT } from '../build.mjs';
import { COMMAND_MAX_BUFFER } from '../diff-size.mjs';
import { loadProjectBinding } from '../project-binding.mjs';

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_USAGE = 2;
const USAGE =
	'usage: node scripts/harness/context/ctx.mjs --file <path> [--lines a-b] [--tests] [--consumers] [--conventions <env>] | --diff <base> [--siblings] [--rules]';
const FILE_OPTION = '--file';
const LINES_OPTION = '--lines';
const TESTS_OPTION = '--tests';
const CONSUMERS_OPTION = '--consumers';
const CONVENTIONS_OPTION = '--conventions';
const DIFF_OPTION = '--diff';
const SIBLINGS_OPTION = '--siblings';
const RULES_OPTION = '--rules';
const VALUE_OPTIONS = [FILE_OPTION, LINES_OPTION, CONVENTIONS_OPTION, DIFF_OPTION];
const FLAG_OPTIONS = [TESTS_OPTION, CONSUMERS_OPTION, SIBLINGS_OPTION, RULES_OPTION];
const FILE_ONLY_OPTIONS = [LINES_OPTION, TESTS_OPTION, CONSUMERS_OPTION, CONVENTIONS_OPTION];
const DIFF_ONLY_OPTIONS = [SIBLINGS_OPTION, RULES_OPTION];
const NONE = 'none';
const UNTRACKED_STATUS = '?';
const GRAPH_BINARY_VARIABLE = 'FLUXPUT_GRAPHIFY_BIN';
const DEFAULT_GRAPH_BINARY = 'graphify';
const GRAPH_TIMEOUT_MS = 120_000;
const GRAPH_FALLBACK_LINE = 'graph unavailable — git grep fallback';
const LINE_RANGE = /^(\d+)-(\d+)$/;
const GRAPH_INCOMING_EDGE = /^\s*<--\s.*\[[^\]]+\]\s+\[[A-Z]+\]\s+(\S+):L\d+\s*$/;
const SECTION_HEADING = /^##\s+(.+?)\s*$/;
const SECTION_END = /^#{1,2}\s/;
const RENAME_OR_COPY = /^[RC]/;
const BACKTICK_TOKEN = /`([^`\n]+)`/g;
const STRING_LITERAL = /(["'`])((?:(?!\1)[^\\\n])+)\1/g;
const CLASS_TOKEN = /^[a-z0-9!-][a-z0-9:/.[\]%#_-]*$/;
const CLASS_MARKER = /[-:]/;
const DOC_FILE = /\.mdx?$/;
const TEST_FILE_NAME = /\.(test|spec)\.[cm]?[jt]sx?$/;
const HOOK_FILE = /^use[A-Z]/;
const HOOK_KEYWORD = 'hook';
const MIN_KEYWORD_LENGTH = 3;
const STOP_WORDS = new Set(['and', 'the', 'for', 'with', 'not', 'its', 'src']);
const MAX_LITERALS = 10;
const MAX_SIBLINGS_PER_LITERAL = 20;
const MAX_RULE_LINES = 60;
const MAX_UNTRACKED_BYTES = 1024 * 1024;
const NUL_CHARACTER = '\0';

class UsageError extends Error {}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const escapeExtendedRegExp = (text) => text.replace(/[.[\]()*+?{}|^$\\]/g, '\\$&');

const orNone = (lines) => (lines.length > 0 ? lines : [NONE]);

const section = (heading, lines) => ({ heading, lines: orNone(lines) });

const uniqueSorted = (values) => [...new Set(values)].sort();

const withoutExtension = (file) => file.replace(/\.[^./]+$/, '');

const fileStem = (file) => path.posix.basename(file).split('.')[0];

function isFile(absolutePath) {
	try {
		return statSync(absolutePath).isFile();
	} catch {
		return false;
	}
}

function textLines(text) {
	const lines = text.split(/\r?\n/);
	return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

function runGit(root, args) {
	return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: COMMAND_MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'] });
}

function nulFields(output) {
	return output.split(NUL_CHARACTER).filter((field) => field !== '');
}

function gitGrep(root, args) {
	const result = spawnSync('git', ['grep', ...args], { cwd: root, encoding: 'utf8', maxBuffer: COMMAND_MAX_BUFFER });
	if (result.status === 0) return result.stdout;
	if (result.status === 1) return '';
	throw new Error(`git grep failed: ${(result.stderr ?? '').trim()}`);
}

function parseArguments(argv) {
	const values = new Map();
	const order = [];
	for (let index = 0; index < argv.length; index += 1) {
		const option = argv[index];
		if (!VALUE_OPTIONS.includes(option) && !FLAG_OPTIONS.includes(option)) throw new UsageError(`unknown argument ${option}`);
		if (values.has(option)) throw new UsageError(`${option} is given twice`);
		order.push(option);
		if (FLAG_OPTIONS.includes(option)) {
			values.set(option, true);
		} else {
			const value = argv[index + 1];
			if (value === undefined || value.startsWith('--')) throw new UsageError(`${option} needs a value`);
			values.set(option, value);
			index += 1;
		}
	}
	return { values, order };
}

function assertOneMode(values) {
	const hasFile = values.has(FILE_OPTION);
	const hasDiff = values.has(DIFF_OPTION);
	if (hasFile && hasDiff) throw new UsageError(`${FILE_OPTION} and ${DIFF_OPTION} cannot be combined`);
	if (!hasFile && !hasDiff) throw new UsageError(`give ${FILE_OPTION} <path> or ${DIFF_OPTION} <base>`);
	const mode = hasFile ? FILE_OPTION : DIFF_OPTION;
	const misplaced = (hasFile ? DIFF_ONLY_OPTIONS : FILE_ONLY_OPTIONS).filter((option) => values.has(option));
	if (misplaced.length > 0) throw new UsageError(`${misplaced.join(', ')} cannot be used with ${mode}`);
	return mode;
}

function repositoryFile(root, file) {
	const absolute = path.resolve(process.cwd(), file);
	const relative = path.relative(root, absolute);
	if (relative.startsWith('..') || path.isAbsolute(relative)) throw new UsageError(`${file} is outside the repository`);
	if (!isFile(absolute)) throw new UsageError(`${file} is not a file`);
	return relative.split(path.sep).join('/');
}

function lineRangeOf(value) {
	if (value === undefined) return null;
	const match = LINE_RANGE.exec(value);
	if (match === null) throw new UsageError(`${LINES_OPTION} takes a-b, got ${value}`);
	const start = Number(match[1]);
	const end = Number(match[2]);
	if (start < 1 || end < start) throw new UsageError(`${LINES_OPTION} needs 1 <= a <= b, got ${value}`);
	return { start, end };
}

function environmentsOf(root) {
	return [...loadProjectBinding(root).environments, HARNESS_ENVIRONMENT];
}

function environmentOf(root, id) {
	const environments = environmentsOf(root);
	const environment = environments.find((candidate) => candidate.id === id);
	if (environment === undefined) {
		throw new UsageError(`unknown environment ${id}; expected one of ${environments.map((candidate) => candidate.id).join(', ')}`);
	}
	return environment;
}

function conventionsFileOf(environment) {
	return path.posix.join(environment.docs.path, environment.docs.conventions ?? environment.docs.read_in_full[0]);
}

function trackedAndUntrackedFiles(root) {
	return nulFields(runGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']));
}

function fileSection(root, file, range) {
	const numbered = textLines(readFileSync(path.join(root, file), 'utf8')).map((text, index) => ({ number: index + 1, text }));
	const shown = range === null ? numbered : numbered.filter(({ number }) => number >= range.start && number <= range.end);
	return section(
		`## file ${file}`,
		shown.map(({ number, text }) => (text === '' ? `${number}:` : `${number}: ${text}`)),
	);
}

function testFilesOf(root, file) {
	const testName = new RegExp(`^${escapeRegExp(fileStem(file))}(\\.[\\w-]+)*\\.(test|spec)\\.[cm]?[jt]sx?$`);
	const sameStemTests = trackedAndUntrackedFiles(root).filter((candidate) => candidate !== file && testName.test(path.posix.basename(candidate)));
	const importingTests = importingFiles(root, file).filter((candidate) => TEST_FILE_NAME.test(candidate));
	return uniqueSorted([...sameStemTests, ...importingTests]);
}

function graphNodeId(file) {
	return withoutExtension(file)
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '_');
}

function graphBinary() {
	const configured = process.env[GRAPH_BINARY_VARIABLE];
	return isNonEmptyString(configured) ? configured : DEFAULT_GRAPH_BINARY;
}

function graphConsumers(root, file) {
	const result = spawnSync(graphBinary(), ['explain', graphNodeId(file)], {
		cwd: root,
		encoding: 'utf8',
		timeout: GRAPH_TIMEOUT_MS,
		maxBuffer: COMMAND_MAX_BUFFER,
	});
	if (result.error !== undefined || result.status !== 0) return null;
	const consumers = result.stdout
		.split('\n')
		.map((line) => GRAPH_INCOMING_EDGE.exec(line)?.[1])
		.filter((consumer) => consumer !== undefined && consumer !== file);
	return uniqueSorted(consumers);
}

function importingFiles(root, file) {
	const stem = escapeExtendedRegExp(fileStem(file));
	const importPattern = `(from|import|require)[[:space:]]*\\(?[[:space:]]*['"]([^'"]*/)?${stem}(\\.[a-z]+)?['"]`;
	const files = nulFields(gitGrep(root, ['-l', '-z', '-E', '--untracked', '-e', importPattern]));
	return uniqueSorted(files.filter((candidate) => candidate !== file));
}

function consumerLines(root, file) {
	const consumers = graphConsumers(root, file);
	if (consumers !== null) return consumers;
	return [GRAPH_FALLBACK_LINE, ...orNone(importingFiles(root, file))];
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

function conventionsSections(root, environment, file) {
	const docFile = conventionsFileOf(environment);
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

function fileContext(root, values) {
	const file = repositoryFile(root, values.get(FILE_OPTION));
	const range = lineRangeOf(values.get(LINES_OPTION));
	const environment = values.has(CONVENTIONS_OPTION) ? environmentOf(root, values.get(CONVENTIONS_OPTION)) : null;
	const sections = [fileSection(root, file, range)];
	if (values.has(TESTS_OPTION)) sections.push(section('## tests', testFilesOf(root, file)));
	if (values.has(CONSUMERS_OPTION)) sections.push(section('## consumers', consumerLines(root, file)));
	if (environment !== null) sections.push(...conventionsSections(root, environment, file));
	return sections;
}

function mergeBaseOf(root, base) {
	try {
		return runGit(root, ['merge-base', base, 'HEAD']).trim();
	} catch {
		throw new UsageError(`cannot find the merge-base of ${base} and HEAD`);
	}
}

function trackedChanges(root, mergeBase) {
	const fields = runGit(root, ['diff', '--name-status', '-z', '--no-color', mergeBase]).split(NUL_CHARACTER);
	const changes = [];
	let index = 0;
	while (index < fields.length && fields[index] !== '') {
		const status = fields[index];
		const pathCount = RENAME_OR_COPY.test(status) ? 2 : 1;
		changes.push({ status, paths: fields.slice(index + 1, index + 1 + pathCount) });
		index += 1 + pathCount;
	}
	return changes;
}

function untrackedChanges(root) {
	return nulFields(runGit(root, ['ls-files', '-z', '--others', '--exclude-standard'])).map((file) => ({
		status: UNTRACKED_STATUS,
		paths: [file],
	}));
}

function addedLinesOfDiff(root, mergeBase) {
	const added = new Map();
	let current = null;
	let inHeader = false;
	const output = runGit(root, ['diff', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', mergeBase]);
	for (const line of output.split('\n')) {
		if (line.startsWith('diff --git ')) {
			inHeader = true;
			current = null;
		} else if (inHeader && line.startsWith('+++ ')) {
			current = line.startsWith('+++ b/') ? line.slice('+++ b/'.length) : null;
		} else if (line.startsWith('@@')) {
			inHeader = false;
		} else if (!inHeader && current !== null && line.startsWith('+')) {
			added.set(current, [...(added.get(current) ?? []), line.slice(1)]);
		}
	}
	return added;
}

function untrackedText(root, file) {
	const absolute = path.join(root, file);
	if (!isFile(absolute) || statSync(absolute).size > MAX_UNTRACKED_BYTES) return null;
	const text = readFileSync(absolute, 'utf8');
	return text.includes(NUL_CHARACTER) ? null : text;
}

function addedLinesOf(root, mergeBase, untracked) {
	const added = addedLinesOfDiff(root, mergeBase);
	for (const { paths } of untracked) {
		const text = untrackedText(root, paths[0]);
		if (text !== null) added.set(paths[0], textLines(text));
	}
	return added;
}

function isClassString(literal) {
	const tokens = literal.trim().split(/\s+/);
	return tokens.length >= 2 && tokens.every((token) => CLASS_TOKEN.test(token)) && tokens.some((token) => CLASS_MARKER.test(token));
}

function codeLines(added) {
	return [...added].filter(([file]) => !DOC_FILE.test(file));
}

function classLiteralsOf(added) {
	const literals = codeLines(added).flatMap(([, lines]) =>
		lines.flatMap((line) => [...line.matchAll(STRING_LITERAL)].map((match) => match[2]).filter(isClassString)),
	);
	return [...new Set(literals)].slice(0, MAX_LITERALS);
}

function siblingMatches(root, literal, changedFiles) {
	return gitGrep(root, ['-n', '-z', '-F', '--untracked', '-e', literal])
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => line.split(NUL_CHARACTER))
		.filter(([file]) => !changedFiles.has(file))
		.slice(0, MAX_SIBLINGS_PER_LITERAL)
		.map(([file, lineNumber]) => `  ${file}:${lineNumber}`);
}

function siblingLines(root, added, changedFiles) {
	return classLiteralsOf(added).flatMap((literal) => {
		const matches = siblingMatches(root, literal, changedFiles);
		return matches.length > 0 ? [JSON.stringify(literal), ...matches] : [];
	});
}

function ruleTokensOf(line) {
	return [...line.matchAll(BACKTICK_TOKEN)].map((match) => match[1].trim()).filter((token) => token.length >= MIN_KEYWORD_LENGTH);
}

const mentions = (text, token) => new RegExp(`(?<![\\w-])${escapeRegExp(token)}(?![\\w-])`).test(text);

function addedTextByConventions(environments, added) {
	const byConventions = new Map();
	for (const [file, lines] of codeLines(added)) {
		for (const environment of environments.filter(({ paths }) => paths.some((prefix) => file.startsWith(prefix)))) {
			const docFile = conventionsFileOf(environment);
			byConventions.set(docFile, [...(byConventions.get(docFile) ?? []), ...lines]);
		}
	}
	return byConventions;
}

function ruleLines(root, added) {
	const rules = [];
	for (const [docFile, lines] of addedTextByConventions(environmentsOf(root), added)) {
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

function diffContext(root, values) {
	const base = values.get(DIFF_OPTION);
	const mergeBase = mergeBaseOf(root, base);
	const untracked = untrackedChanges(root);
	const changes = [...trackedChanges(root, mergeBase), ...untracked];
	const sections = [
		section(
			`## diff ${base}`,
			changes.map(({ status, paths }) => [status, ...paths].join('\t')),
		),
	];
	if (!values.has(SIBLINGS_OPTION) && !values.has(RULES_OPTION)) return sections;
	const added = addedLinesOf(root, mergeBase, untracked);
	if (values.has(SIBLINGS_OPTION)) {
		const changedFiles = new Set(changes.flatMap(({ paths }) => paths));
		sections.push(section('## siblings', siblingLines(root, added, changedFiles)));
	}
	if (values.has(RULES_OPTION)) sections.push(section('## rules', ruleLines(root, added)));
	return sections;
}

function render(sections) {
	return `${sections.map(({ heading, lines }) => [heading, ...lines].join('\n')).join('\n\n')}\n`;
}

function recordUsage(root, options) {
	try {
		const log = usageLogPath(root);
		if (!existsSync(log)) return false;
		appendFileSync(log, `${JSON.stringify({ event: CTX_EVENT, options, at: new Date().toISOString() })}\n`);
		return true;
	} catch {
		return false;
	}
}

function main(argv) {
	try {
		const { values, order } = parseArguments(argv);
		const mode = assertOneMode(values);
		const root = repositoryRoot(process.cwd());
		const sections = mode === FILE_OPTION ? fileContext(root, values) : diffContext(root, values);
		process.stdout.write(render(sections));
		recordUsage(root, order);
		return EXIT_OK;
	} catch (error) {
		const isUsage = error instanceof UsageError;
		process.stderr.write(`ctx: ${error.message}\n${isUsage ? `${USAGE}\n` : ''}`);
		return isUsage ? EXIT_USAGE : EXIT_ERROR;
	}
}

process.exitCode = main(process.argv.slice(2));
