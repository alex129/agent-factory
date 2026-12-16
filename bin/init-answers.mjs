import { cancel, confirm, isCancel, select, text } from '@clack/prompts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNode, parseDocument } from 'yaml';
import { migrateBindingText, parseProjectBinding } from '../scripts/project-binding.mjs';
import { deriveTelemetry, readJson } from './project-detection.mjs';

const BINDING_FILE = path.join('harness', 'project.yaml');
const INSTRUCTIONS_FILE = path.join('harness', 'instructions.md');
const APP_DOCS_LINE = /^- `\{\{project:environments\.app\.docs\.path\}\}` — .*$/m;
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
const ROOT_PATH = './';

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

function environmentIds(detected) {
	return detected.binding.environments?.map((environment) => environment.id) ?? ['app'];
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
	answers.useEnvironments = await prompter.confirm({
		message: `Environments: ${environmentIds(detected).join(', ')}. Keep them?`,
		initialValue: true,
	});
	return answers;
}

export function defaultInitAnswers() {
	return { language: DEFAULT_LANGUAGE, languageName: DEFAULT_LANGUAGE_NAME, tracker: DEFAULT_TRACKER, useEnvironments: true };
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

function unitFiles(environments) {
	return environments.flatMap((environment) => environment.paths.map((dir) => (dir === ROOT_PATH ? '' : dir)).map((dir) => `${dir}**/*.test.*`));
}

function environmentValues(doc, detected) {
	const detectedEnvironments = detected.binding.environments;
	if (detectedEnvironments === undefined) return;
	const template = currentValue(doc, ['environments', 0]);
	const environments = detectedEnvironments.map((environment, index) => ({ ...template, ...environment, tasks_rank: index + 1 }));
	const reference = (environment) => `{{project:environments.${environment.id}.test_command}}`;
	setValue(doc, ['environments'], environments);
	setValue(doc, ['code_roots'], detected.binding.code_roots);
	setValue(
		doc,
		['test_commands'],
		environments.map((environment) => ({ label: `${environment.label} tests`, command: reference(environment) })),
	);
	setValue(
		doc,
		['ci', 'templates', 'local_hook_coverage'],
		environments.map((environment) => `- ${environment.label} tests (${reference(environment)}) — run in CI`).join('\n'),
	);
	setValue(doc, ['tests', 'unit', 'files'], unitFiles(environments));
	setValue(doc, ['tests', 'verification', 'package_typecheck'], reference(environments[0]));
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
	const detectedValues = { ...detected.binding, environments: undefined, code_roots: undefined };
	setValue(doc, [], detectedValues);
	if (answers.useEnvironments !== false) environmentValues(doc, detected);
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
	if (answers.useEnvironments !== false) writeEnvironmentDocs(projectRoot, detected);
}

function writeEnvironmentDocs(projectRoot, detected) {
	const environments = detected.binding.environments;
	const file = path.join(projectRoot, INSTRUCTIONS_FILE);
	if (environments === undefined || !existsSync(file)) return;
	const lines = environments
		.map((environment) => `- \`{{project:environments.${environment.id}.docs.path}}\` — {{project:environments.${environment.id}.label}}`)
		.join('\n');
	writeFileSync(file, readFileSync(file, 'utf8').replace(APP_DOCS_LINE, lines));
}
