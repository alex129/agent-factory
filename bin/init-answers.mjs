import { cancel, confirm, isCancel, select, text } from '@clack/prompts';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNode, parseDocument } from 'yaml';
import { migrateBindingText, parseProjectBinding } from '../scripts/project-binding.mjs';
import { deriveTelemetry, readJson } from './project-detection.mjs';

const BINDING_FILE = path.join('harness', 'project.yaml');
const DEFAULTS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'defaults.yaml');
const TRACKERS = {
	linear: { name: 'Linear', connector: 'linear' },
	github: { name: 'GitHub Issues', connector: 'github' },
	jira: { name: 'Jira', connector: 'jira' },
};
const OPERATIONS = ['read', 'children', 'find', 'set_state', 'create'];
const FILE_TRACKER = {
	name: 'Task files',
	connector: 'none',
	team: 'none',
	read: 'reading the file tasks/<ID>.md of the repository (its title, description and acceptance criteria), with no tracker call',
	children: 'listing the files under tasks/ whose front matter names the issue as parent, with no tracker call',
	find: 'listing the files under tasks/ and matching their title line, with no tracker call',
	set_state: 'writing the state line of the file tasks/<ID>.md, with no tracker call',
	create: 'writing a new file tasks/<ID>.md with its title and description, with no tracker call',
};
const DEFAULT_LANGUAGE = 'en';
const DEFAULT_LANGUAGE_NAME = 'English';
const DEFAULT_TRACKER = 'none';
const DEFAULT_BASE_BRANCH = 'main';

function unwrap(value) {
	if (isCancel(value)) {
		cancel('Cancelled');
		throw new Error('init cancelled');
	}
	return value;
}

export function createPrompter() {
	const ask = (prompt) => async (options) => unwrap(await prompt(options));
	return { text: ask(text), select: ask(select), confirm: ask(confirm) };
}

function languageNameOf(code) {
	try {
		return new Intl.DisplayNames([DEFAULT_LANGUAGE], { type: 'language' }).of(code) ?? code;
	} catch {
		return code;
	}
}

async function askBaseBranch(detected, prompter) {
	const { baseBranchCandidates: candidates } = detected;
	const resolved = detected.binding.ci?.base_branch;
	if (resolved !== undefined && candidates.length <= 1) return resolved;
	if (candidates.length > 1) {
		const options = candidates.map((branch) => ({ value: branch, label: branch }));
		return prompter.select({ message: 'Base branch', initialValue: resolved ?? candidates[0], options });
	}
	return prompter.text({ message: 'Base branch', initialValue: DEFAULT_BASE_BRANCH });
}

function readMigratedDocument(projectRoot) {
	const text = readFileSync(path.join(projectRoot, BINDING_FILE), 'utf8');
	return parseDocument(migrateBindingText(text, readFileSync(DEFAULTS_FILE, 'utf8')).text);
}

function customTrackerOption(tracker) {
	const { connector } = tracker;
	if (connector === undefined || connector === DEFAULT_TRACKER || TRACKERS[connector] !== undefined) return [];
	return [{ value: connector, label: tracker.name ?? connector }];
}

export async function askInitAnswers({ detected, prompter, projectRoot, completing = false }) {
	const manifest = readJson(path.join(projectRoot, 'package.json')) ?? {};
	const binding = completing ? (readMigratedDocument(projectRoot).toJSON() ?? {}) : {};
	const tracker = binding.tracker ?? {};
	const missing = (value) => !completing || value === undefined;
	const answers = {};
	if (missing(binding.product?.name)) {
		answers.name = await prompter.text({ message: 'Product name', initialValue: manifest.name ?? path.basename(projectRoot) });
	}
	if (missing(binding.product?.description)) {
		answers.description = await prompter.text({ message: 'Product description', initialValue: manifest.description ?? '' });
	}
	const language = binding.reports?.language;
	if (missing(language)) {
		answers.language = await prompter.text({ message: 'Report language (code)', initialValue: DEFAULT_LANGUAGE });
	}
	if (missing(binding.reports?.language_name)) {
		const code = answers.language ?? language ?? DEFAULT_LANGUAGE;
		answers.languageName = await prompter.text({
			message: 'Report language name',
			initialValue: code === DEFAULT_LANGUAGE ? DEFAULT_LANGUAGE_NAME : languageNameOf(code),
		});
	}
	const trackerKeys = [tracker.name, tracker.connector, tracker.issue_prefix, ...OPERATIONS.map((operation) => tracker[operation])];
	if (trackerKeys.some(missing)) {
		const options = [DEFAULT_TRACKER, ...Object.keys(TRACKERS)].map((value) => ({ value, label: value }));
		options.push(...customTrackerOption(tracker));
		answers.tracker = await prompter.select({ message: 'Issue tracker', initialValue: tracker.connector ?? DEFAULT_TRACKER, options });
		if (answers.tracker !== DEFAULT_TRACKER && missing(tracker.team)) {
			answers.team = await prompter.text({ message: 'Team or project key', initialValue: 'my-team' });
		}
		if (missing(tracker.issue_prefix)) {
			const initialValue = answers.tracker === DEFAULT_TRACKER ? 'TASK-' : 'TKT-';
			answers.issuePrefix = await prompter.text({ message: 'Issue id prefix, for example TKT-', initialValue });
		}
	}
	if (missing(binding.ci?.base_branch)) answers.baseBranch = await askBaseBranch(detected, prompter);
	return answers;
}

export function defaultInitAnswers() {
	return { language: DEFAULT_LANGUAGE, languageName: DEFAULT_LANGUAGE_NAME, tracker: DEFAULT_TRACKER };
}

function currentValue(doc, keys) {
	const node = doc.getIn(keys);
	return isNode(node) ? node.toJSON() : node;
}

function setValue(doc, keys, value, onlyMissing = false) {
	if (value === undefined || value === '') return;
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		for (const [key, child] of Object.entries(value)) setValue(doc, [...keys, key], child, onlyMissing);
		return;
	}
	if (onlyMissing && doc.hasIn(keys)) return;
	if (JSON.stringify(currentValue(doc, keys)) === JSON.stringify(value)) return;
	doc.setIn(keys, value);
}

function trackerValues(answers, current) {
	if (answers.tracker === undefined) return {};
	const isFiles = answers.tracker === DEFAULT_TRACKER;
	const preset = TRACKERS[answers.tracker];
	const { issuePrefix = current.issue_prefix } = answers;
	const sameConnector = current.connector === answers.tracker;
	const identity = isFiles
		? FILE_TRACKER
		: sameConnector
			? { name: current.name ?? preset?.name ?? answers.tracker, connector: answers.tracker }
			: (preset ?? { name: current.name ?? answers.tracker, connector: answers.tracker });
	const operations = Object.fromEntries(
		OPERATIONS.map((operation) => [operation, isFiles ? FILE_TRACKER[operation] : `${operation} with the ${identity.name} connector`]),
	);
	return {
		name: identity.name,
		connector: identity.connector,
		team: isFiles ? FILE_TRACKER.team : answers.team,
		issue_prefix: issuePrefix,
		branch_prefix: issuePrefix?.toLowerCase(),
		...operations,
	};
}

export function applyInitAnswers(projectRoot, detected, answers, { completing = false } = {}) {
	const file = path.join(projectRoot, BINDING_FILE);
	const doc = readMigratedDocument(projectRoot);
	setValue(doc, [], detected.binding, completing);
	const manager = detected.binding.toolchain?.package_manager;
	const hasTestScript = readJson(path.join(projectRoot, 'package.json'))?.scripts?.test !== undefined;
	if (manager !== undefined && hasTestScript) setValue(doc, ['tests', 'unit', 'run_file'], `${manager} run test -- <file>`, completing);
	setValue(doc, ['product'], { name: answers.name, description: answers.description });
	setValue(doc, ['product', 'agents_title'], answers.name, completing);
	if (answers.name) setValue(doc, ['telemetry'], deriveTelemetry(answers.name), completing);
	setValue(doc, ['reports'], { language: answers.language, language_name: answers.languageName });
	const currentTracker = currentValue(doc, ['tracker']) ?? {};
	setValue(doc, ['tracker'], trackerValues(answers, currentTracker), completing && currentTracker.connector === answers.tracker);
	setValue(doc, ['ci', 'base_branch'], answers.baseBranch);
	parseProjectBinding(doc.toString());
	writeFileSync(file, doc.toString());
}
