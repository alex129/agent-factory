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

export async function askInitAnswers({ detected, prompter, projectRoot }) {
	const manifest = readJson(path.join(projectRoot, 'package.json')) ?? {};
	const answers = {};
	answers.name = await prompter.text({ message: 'Product name', initialValue: manifest.name ?? path.basename(projectRoot) });
	answers.description = await prompter.text({ message: 'Product description', initialValue: manifest.description ?? '' });
	answers.language = await prompter.text({ message: 'Report language (code)', initialValue: DEFAULT_LANGUAGE });
	answers.languageName = await prompter.text({
		message: 'Report language name',
		initialValue: answers.language === DEFAULT_LANGUAGE ? DEFAULT_LANGUAGE_NAME : languageNameOf(answers.language),
	});
	const options = [DEFAULT_TRACKER, ...Object.keys(TRACKERS)].map((value) => ({ value, label: value }));
	answers.tracker = await prompter.select({ message: 'Issue tracker', initialValue: DEFAULT_TRACKER, options });
	if (answers.tracker !== DEFAULT_TRACKER) {
		answers.team = await prompter.text({ message: 'Team or project key', initialValue: 'my-team' });
		answers.issuePrefix = await prompter.text({ message: 'Issue id prefix, for example TKT-', initialValue: 'TKT-' });
	}
	answers.baseBranch = await askBaseBranch(detected, prompter);
	return answers;
}

export function defaultInitAnswers() {
	return { language: DEFAULT_LANGUAGE, languageName: DEFAULT_LANGUAGE_NAME, tracker: DEFAULT_TRACKER };
}

function currentValue(doc, keys) {
	const node = doc.getIn(keys);
	return isNode(node) ? node.toJSON() : node;
}

function setValue(doc, keys, value) {
	if (value === undefined || value === '') return;
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		for (const [key, child] of Object.entries(value)) setValue(doc, [...keys, key], child);
		return;
	}
	if (JSON.stringify(currentValue(doc, keys)) === JSON.stringify(value)) return;
	doc.setIn(keys, value);
}

function trackerValues(answers) {
	if (answers.tracker === undefined || answers.tracker === DEFAULT_TRACKER) return {};
	const { issuePrefix } = answers;
	return {
		name: TRACKERS[answers.tracker].name,
		connector: TRACKERS[answers.tracker].connector,
		team: answers.team,
		issue_prefix: issuePrefix,
		branch_prefix: issuePrefix?.toLowerCase(),
		read: issuePrefix && `reading the issue ${issuePrefix}<n> from the tracker`,
	};
}

export function applyInitAnswers(projectRoot, detected, answers) {
	const file = path.join(projectRoot, BINDING_FILE);
	const doc = parseDocument(migrateBindingText(readFileSync(file, 'utf8'), readFileSync(DEFAULTS_FILE, 'utf8')).text);
	setValue(doc, [], detected.binding);
	const manager = detected.binding.toolchain?.package_manager;
	const hasTestScript = readJson(path.join(projectRoot, 'package.json'))?.scripts?.test !== undefined;
	if (manager !== undefined && hasTestScript) setValue(doc, ['tests', 'unit', 'run_file'], `${manager} run test -- <file>`);
	setValue(doc, ['product'], { name: answers.name, description: answers.description, agents_title: answers.name });
	if (answers.name) setValue(doc, ['telemetry'], deriveTelemetry(answers.name));
	setValue(doc, ['reports'], { language: answers.language, language_name: answers.languageName });
	setValue(doc, ['tracker'], trackerValues(answers));
	setValue(doc, ['ci', 'base_branch'], answers.baseBranch);
	parseProjectBinding(doc.toString());
	writeFileSync(file, doc.toString());
}
