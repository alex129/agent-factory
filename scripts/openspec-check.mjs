import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, matchesGlob, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { environmentSectionOrder, environmentsByTasksRank, loadRepositoryTasksBinding } from './project-binding.mjs';
import { projectRoot } from './project-root.mjs';

const ORDER_HINT_PREFIX = 'sections go ';
const TASK_ORDER_HINT_PREFIX = 'tasks go ';
const LEGACY_TAG = /\[[A-Z][A-Z0-9]*-\d+\]\s*$/;
const SECTION_LIMIT = 4;
const CHANGE_METADATA_FILE = '.openspec.yaml';
const CREATED_LINE = /^created:\s*['"]?(\d{4}-\d{2}-\d{2})['"]?\s*(?:#.*)?$/m;
const URL_SCHEME = '://';
const WHITESPACE = /\s/;
const GLOB_CHARACTER = /[*?[{]/;
const SECTION_HEADER = /^## (\d+)\. (.+?)(?: \[[A-Z][A-Z0-9]*-\d+\])?\s*$/;
const ANY_SECTION_HEADER = /^## /;
const DESCRIPTION_SEPARATOR = ' — ';
const HARNESS_SECTION = /^Harness: \S/;
const VERIFICATION_GROUP = /^(?:verification|verify|qa|final checks?)$/i;
const TEST_GROUP = /\btests?\b(?:\s*\(.*\))?$/i;
const TASK_LINE = /^- \[[ xX]\] \d+(?:\.\d+)*\s+(.*)$/;
const TEST_WRITER_MARKER = '(test-writer)';
const PRODUCTION_AFTER_TEST_WRITER = 'production task after a (test-writer) task in the same section';
const VERIFY_WITH = /Verify with:?\s+(?=`)/gi;
const BACKTICK_SPAN = /`([^`]+)`/g;
const COMMAND_WORDS = new Set(['pnpm', 'npm', 'npx', 'node', 'cd']);
const FENCE = /^\s*```/;
const UNIT_PROJECTS = new Set(['unit', 'unit-fast', 'unit-isolated']);
const UNIT_TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs|mts)$/;
const NON_UNIT_TEST_PATH = /(?:^|\/)(?:integration|e2e)\/|\.integration\.test\./;
const HARNESS_COMMANDS = new Set(['pnpm harness:build', 'pnpm harness:check']);
const HARNESS_TEST_COMMAND = 'pnpm harness:test';
const COMMAND_HEAD_LENGTH = 6;
const DELTA_HEADER = /^## (ADDED|MODIFIED|REMOVED|RENAMED) Requirements\b/;
const REQUIREMENT_HEADER = /^### Requirement:/;
const SCENARIO_HEADER = /^#### Scenario:/;
const OPEN_ITEM_MARKER = /^\s*>\s*(?:\*\*)?Open Item\s+\d+/i;
const DELTAS_REQUIRING_SCENARIOS = new Set(['ADDED', 'MODIFIED']);

export function environmentRanksFromBinding(binding) {
	return new Map(environmentsByTasksRank(binding).map((environment) => [environment.label, environment.tasks_rank]));
}

export function orderHintFromBinding(binding) {
	return `${ORDER_HINT_PREFIX}${environmentSectionOrder(binding)}`;
}

export function formatFinding({ artifact, line, message }) {
	return `${artifact}:${line} ${message}`;
}

function unfencedLines(content) {
	const lines = content.split('\n');
	let insideFence = false;
	return lines.map((text, index) => {
		if (FENCE.test(text)) {
			insideFence = !insideFence;
			return { text, number: index + 1, fenced: true };
		}
		return { text, number: index + 1, fenced: insideFence };
	});
}

function sectionEnvironment(name) {
	const separatorIndex = name.indexOf(DESCRIPTION_SEPARATOR);
	return (separatorIndex === -1 ? name : name.slice(0, separatorIndex)).trim();
}

function splitFilter(tokens) {
	if (tokens[0] !== 'pnpm') return null;
	const [, flag, next] = tokens;
	if (flag === '--filter' || flag === '-F') return next ? tokens.slice(3) : null;
	if (flag?.startsWith('--filter=') && flag.length > '--filter='.length) return tokens.slice(2);
	return null;
}

function isUnitTestFile(file) {
	return UNIT_TEST_FILE.test(file) && !NON_UNIT_TEST_PATH.test(file);
}

function scopedUnitRunRejection(args) {
	const files = [];
	for (let index = 0; index < args.length; index++) {
		const arg = args[index];
		if (arg.startsWith('--project=')) {
			if (!UNIT_PROJECTS.has(arg.slice('--project='.length))) return 'not a unit project';
		} else if (arg === '--project') {
			index++;
			if (!UNIT_PROJECTS.has(args[index])) return 'not a unit project';
		} else if (arg.startsWith('-')) {
			return 'flag not allowed';
		} else {
			files.push(arg);
		}
	}
	if (files.length === 0) return 'no test file';
	return files.every(isUnitTestFile) ? null : 'not a unit test file';
}

function isHarnessCommand(normalized) {
	return HARNESS_COMMANDS.has(normalized) || normalized === HARNESS_TEST_COMMAND;
}

function harnessCommandRejection(normalized, { harness, testWriter }) {
	if (!harness) return 'harness command outside a Harness section';
	if (normalized === HARNESS_TEST_COMMAND && !testWriter) return 'only a harness (test-writer) task may name it';
	return null;
}

export function verifyCommandRejection(command, { harness = false, testWriter = false } = {}) {
	const normalized = command.trim().split(/\s+/).join(' ');
	if (isHarnessCommand(normalized)) return harnessCommandRejection(normalized, { harness, testWriter });
	const rest = splitFilter(normalized.split(' '));
	if (rest === null) return 'not an allowed command';
	if (rest.length === 1 && rest[0] === 'ts-check') return null;
	const [exec, vitest, run, ...args] = rest;
	if (exec !== 'exec' || vitest !== 'vitest' || run !== 'run') return 'not an allowed command';
	return scopedUnitRunRejection(args);
}

export function isAllowedVerifyCommand(command, options = {}) {
	return verifyCommandRejection(command, options) === null;
}

function commandHead(command) {
	return command
		.trim()
		.split(/\s+/)
		.filter((token) => !token.includes('/'))
		.slice(0, COMMAND_HEAD_LENGTH)
		.join(' ');
}

function isCommandSpan(span) {
	const [firstToken] = span.trim().split(/\s+/);
	return COMMAND_WORDS.has(firstToken);
}

function verifyCommands(text) {
	const match = [...text.matchAll(VERIFY_WITH)].at(-1);
	if (match === undefined) return [];
	return [...text.slice(match.index + match[0].length).matchAll(BACKTICK_SPAN)].map(([, span]) => span).filter(isCommandSpan);
}

function sectionHeaderFinding({ environment, name, harness }) {
	if (environment === '') return 'malformed section header: use `## N. <Env>` or `## N. Harness: <area>`';
	if (harness) return null;
	if (VERIFICATION_GROUP.test(environment)) {
		return `"${environment}" group is not allowed: no Verification, QA or final-checks section`;
	}
	if (TEST_GROUP.test(name)) {
		return `"${name}" group is not allowed: tests go in each environment's (test-writer) task(s)`;
	}
	return null;
}

export function checkSectionHeader(text) {
	const header = SECTION_HEADER.exec(text);
	const name = header === null ? '' : header[2].trim();
	const environment = sectionEnvironment(name);
	const harness = HARNESS_SECTION.test(environment);
	return { environment, harness, finding: sectionHeaderFinding({ environment, name, harness }) };
}

function sectionOrderCheck(binding) {
	const ranks = environmentRanksFromBinding(binding);
	const orderHint = orderHintFromBinding(binding);
	let highest = { rank: -1, environment: '' };
	return (environment) => {
		const rank = ranks.get(environment);
		if (rank === undefined) return null;
		if (rank < highest.rank) return `${environment} section after ${highest.environment}: ${orderHint}`;
		highest = { rank, environment };
		return null;
	};
}

export function isTestWriterTask(taskText) {
	return taskText.replace(BACKTICK_SPAN, '').includes(TEST_WRITER_MARKER);
}

function openSection(harness) {
	return { harness, testWriterSeen: false, currentTaskIsTestWriter: false };
}

function trackTask(section, text) {
	const task = TASK_LINE.exec(text);
	if (task === null) return null;
	section.currentTaskIsTestWriter = isTestWriterTask(task[1]);
	if (section.currentTaskIsTestWriter) {
		section.testWriterSeen = true;
		return null;
	}
	return section.testWriterSeen ? PRODUCTION_AFTER_TEST_WRITER : null;
}

function verifyFindings(text, { harness, currentTaskIsTestWriter }) {
	return verifyCommands(text).flatMap((command) => {
		const reason = verifyCommandRejection(command, { harness, testWriter: currentTaskIsTestWriter });
		return reason === null ? [] : [`disallowed Verify with command \`${commandHead(command)}\`: ${reason}`];
	});
}

function isSectionHeaderLine({ text, fenced }) {
	return !fenced && ANY_SECTION_HEADER.test(text);
}

function isLegacyShape(lines, binding, created) {
	if (lines.some((line) => isSectionHeaderLine(line) && LEGACY_TAG.test(line.text))) return true;
	return created !== null && created < binding.openspec.group_shape_since;
}

function legacySectionFindings(binding) {
	const orderFinding = sectionOrderCheck(binding);
	return (header) => {
		const finding = header.finding ?? orderFinding(header.environment);
		return finding === null ? [] : [finding];
	};
}

function environmentNameFinding(labels, environment) {
	if (!labels.has(environment)) return null;
	return `"${environment}" section is named after an environment: name each section by the outcome it delivers`;
}

function groupSectionFindings(binding) {
	const labels = new Set(binding.environments.map((environment) => environment.label));
	let sectionCount = 0;
	return (header) => {
		sectionCount += 1;
		const findings = [header.finding ?? environmentNameFinding(labels, header.environment)];
		if (sectionCount === SECTION_LIMIT + 1) {
			findings.push(`section ${sectionCount} exceeds the limit of ${SECTION_LIMIT} sections: reduce scope instead of adding sections`);
		}
		return findings.filter((finding) => finding !== null);
	};
}

function isPathSpan(span) {
	return span.includes('/') && !WHITESPACE.test(span) && !span.includes(URL_SCHEME) && !isCommandSpan(span);
}

function isFilePath(span) {
	if (span.startsWith('@') || span.startsWith('/') || span.endsWith('/')) return false;
	if (extname(span) !== '') return true;
	if (GLOB_CHARACTER.test(span)) return false;
	return statSync(join(projectRoot(), span), { throwIfNoEntry: false })?.isDirectory() !== true;
}

function namedPaths(text) {
	return [...text.matchAll(BACKTICK_SPAN)].map(([, span]) => span.trim()).filter(isPathSpan);
}

function sectionNumber(text, index) {
	const header = SECTION_HEADER.exec(text);
	return header === null ? String(index + 1) : header[1];
}

function groupsStartingAt(items, startsGroup) {
	const groups = [];
	for (const item of items) {
		if (startsGroup(item)) groups.push([item]);
		else groups.at(-1)?.push(item);
	}
	return groups;
}

function isTaskLine({ text }) {
	return TASK_LINE.test(text);
}

function taskFromLines([taskLine, ...continuation]) {
	const [, description] = TASK_LINE.exec(taskLine.text);
	const paths = new Set([taskLine, ...continuation].flatMap(({ text }) => namedPaths(text)));
	return { line: taskLine.number, testWriter: isTestWriterTask(description), paths };
}

function sectionsWithTasks(lines) {
	const unfenced = lines.filter(({ fenced }) => !fenced);
	return groupsStartingAt(unfenced, isSectionHeaderLine).map(([header, ...body], index) => ({
		number: sectionNumber(header.text, index),
		tasks: groupsStartingAt(body, isTaskLine).map(taskFromLines),
	}));
}

function environmentHoldingPath(environments, file) {
	return environments.find(({ paths }) => paths.some((prefix) => file.startsWith(prefix)));
}

function taskEnvironments(task, environments) {
	return [...task.paths]
		.map((file) => environmentHoldingPath(environments, file))
		.filter((environment) => environment !== undefined)
		.sort((first, second) => first.tasks_rank - second.tasks_rank);
}

function taskOrderFindings(section, binding) {
	const orderHint = `${TASK_ORDER_HINT_PREFIX}${environmentSectionOrder(binding)}`;
	const findings = [];
	let highest = null;
	for (const task of section.tasks) {
		if (task.testWriter) continue;
		const environments = taskEnvironments(task, binding.environments);
		if (environments.length === 0) continue;
		const [lowest] = environments;
		const top = environments.at(-1);
		if (highest !== null && lowest.tasks_rank < highest.tasks_rank) {
			findings.push({ line: task.line, message: `${lowest.label} task after a ${highest.label} task in the same section: ${orderHint}` });
		}
		if (highest === null || top.tasks_rank > highest.tasks_rank) highest = top;
	}
	return findings;
}

function isRegistryFile(file, registryFiles) {
	return registryFiles.some((glob) => matchesGlob(file, glob));
}

function sharedFileFindings(sections, registryFiles) {
	const firstSection = new Map();
	const findings = [];
	for (const section of sections) {
		const reported = new Set();
		for (const task of section.tasks) {
			for (const file of task.paths) {
				if (!isFilePath(file) || isRegistryFile(file, registryFiles)) continue;
				const owner = firstSection.get(file);
				if (owner === undefined) {
					firstSection.set(file, section);
					continue;
				}
				if (owner === section || reported.has(file)) continue;
				reported.add(file);
				findings.push({
					line: task.line,
					message: `\`${basename(file)}\` is also named by section ${owner.number}: merge sections ${owner.number} and ${section.number}`,
				});
			}
		}
	}
	return findings;
}

function groupTaskFindings(lines, binding) {
	const sections = sectionsWithTasks(lines);
	return [...sections.flatMap((section) => taskOrderFindings(section, binding)), ...sharedFileFindings(sections, binding.openspec.registry_files)];
}

export function checkTasks(content, { artifact = 'tasks.md', binding = loadRepositoryTasksBinding(), created = null } = {}) {
	const lines = unfencedLines(content);
	const legacy = isLegacyShape(lines, binding, created);
	const findings = [];
	const report = (line, message) => findings.push({ artifact, line, message });
	const sectionFindings = legacy ? legacySectionFindings(binding) : groupSectionFindings(binding);
	let section = openSection(false);

	for (const { text, number, fenced } of lines) {
		if (fenced) continue;
		if (ANY_SECTION_HEADER.test(text)) {
			const header = checkSectionHeader(text);
			section = openSection(header.harness);
			for (const message of sectionFindings(header)) report(number, message);
			continue;
		}
		const taskFinding = trackTask(section, text);
		if (taskFinding !== null) report(number, taskFinding);
		for (const message of verifyFindings(text, section)) report(number, message);
	}
	if (!legacy) for (const { line, message } of groupTaskFindings(lines, binding)) report(line, message);
	return findings.sort((first, second) => first.line - second.line);
}

export function checkSpecDelta(content, artifact) {
	const findings = [];
	let delta = '';
	let requirement = null;
	const closeRequirement = () => {
		if (requirement !== null && DELTAS_REQUIRING_SCENARIOS.has(requirement.delta) && !requirement.hasScenario) {
			findings.push({ artifact, line: requirement.line, message: 'requirement has no `#### Scenario:` block' });
		}
		requirement = null;
	};

	for (const { text, number, fenced } of unfencedLines(content)) {
		if (fenced) continue;
		if (REQUIREMENT_HEADER.test(text)) {
			closeRequirement();
			requirement = { delta, line: number, hasScenario: false };
			continue;
		}
		if (/^#{1,3} /.test(text)) {
			closeRequirement();
			const deltaHeader = DELTA_HEADER.exec(text);
			if (deltaHeader !== null) delta = deltaHeader[1];
			continue;
		}
		if (requirement === null) continue;
		if (SCENARIO_HEADER.test(text)) requirement.hasScenario = true;
		if (OPEN_ITEM_MARKER.test(text)) {
			findings.push({ artifact, line: number, message: 'Open Item marker in spec delta requirement text' });
		}
	}
	closeRequirement();
	return findings;
}

function specDeltaFiles(directory) {
	if (!existsSync(directory)) return [];
	const files = [];
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) files.push(...specDeltaFiles(path));
		else if (entry.isFile() && entry.name === 'spec.md') files.push(path);
	}
	return files.sort();
}

function artifactPath(changeDir, file) {
	return relative(changeDir, file).split(sep).join('/');
}

function changeCreatedDate(changeDir) {
	const metadataPath = join(changeDir, CHANGE_METADATA_FILE);
	if (!existsSync(metadataPath)) return null;
	const created = CREATED_LINE.exec(readFileSync(metadataPath, 'utf8'));
	return created === null ? null : created[1];
}

export function checkChange(changeDir, binding = loadRepositoryTasksBinding()) {
	const tasksPath = join(changeDir, 'tasks.md');
	const findings = existsSync(tasksPath)
		? checkTasks(readFileSync(tasksPath, 'utf8'), { binding, created: changeCreatedDate(changeDir) })
		: [{ artifact: 'tasks.md', line: 1, message: 'tasks.md is missing' }];
	for (const file of specDeltaFiles(join(changeDir, 'specs'))) {
		findings.push(...checkSpecDelta(readFileSync(file, 'utf8'), artifactPath(changeDir, file)));
	}
	return findings;
}

export function main(argv, root = projectRoot()) {
	const [change] = argv;
	if (!change) {
		process.stderr.write('usage: pnpm openspec:check <change>\n');
		return 2;
	}
	const changeDir = join(root, 'openspec', 'changes', change);
	if (!existsSync(changeDir)) {
		process.stderr.write(`openspec/changes/${change}/ does not exist\n`);
		return 2;
	}
	const findings = checkChange(changeDir);
	for (const finding of findings) process.stdout.write(`${formatFinding(finding)}\n`);
	return findings.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = main(process.argv.slice(2));
}
