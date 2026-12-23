import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cancel, confirm, isCancel, select, text } from '@clack/prompts';
import { parseDocument } from 'yaml';
import { migrateBindingText, parseProjectBinding } from '../scripts/project-binding.mjs';
import {
	DEFAULT_LANGUAGE,
	DEFAULT_LANGUAGE_NAME,
	DEFAULT_TRACKER,
	type InitAnswers,
	languageNameOf,
	setInitValues,
	TRACKER_CHOICES,
} from './init-values.ts';
import { readJson } from './project-detection.ts';
import type { Detected } from './project-values.ts';

const BINDING_FILE = path.join('harness', 'project.yaml');
const DEFAULTS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'defaults.yaml');
const DEFAULT_BASE_BRANCH = 'main';

interface TextQuestion {
	message: string;
	initialValue?: string;
}

interface SelectQuestion extends TextQuestion {
	options: { value: string; label: string }[];
}

interface ConfirmQuestion {
	message: string;
	initialValue?: boolean;
}

export interface Prompter {
	text(question: TextQuestion): Promise<string>;
	select(question: SelectQuestion): Promise<string>;
	confirm(question: ConfirmQuestion): Promise<boolean>;
}

function unwrap<Value>(value: Value | symbol): Value {
	if (isCancel(value)) {
		cancel('Cancelled');
		throw new Error('init cancelled');
	}
	return value as Value;
}

export function createPrompter(): Prompter {
	return {
		text: async (question) => unwrap<string>(await text(question)),
		select: async (question) => unwrap<string>(await select<string>(question)),
		confirm: async (question) => unwrap<boolean>(await confirm(question)),
	};
}

async function askBaseBranch(detected: Detected, prompter: Prompter) {
	const { baseBranchCandidates: candidates } = detected;
	const resolved = detected.binding.ci?.base_branch as string | undefined;
	if (resolved !== undefined && candidates.length <= 1) return resolved;
	if (candidates.length > 1) {
		const options = candidates.map((branch) => ({ value: branch, label: branch }));
		return prompter.select({ message: 'Base branch', initialValue: resolved ?? candidates[0] ?? DEFAULT_BASE_BRANCH, options });
	}
	return prompter.text({ message: 'Base branch', initialValue: DEFAULT_BASE_BRANCH });
}

function readMigratedDocument(projectRoot: string) {
	const current = readFileSync(path.join(projectRoot, BINDING_FILE), 'utf8');
	return parseDocument(migrateBindingText(current, readFileSync(DEFAULTS_FILE, 'utf8')).text);
}

async function askProduct(projectRoot: string, prompter: Prompter) {
	const manifest = readJson(path.join(projectRoot, 'package.json')) ?? {};
	const name = await prompter.text({ message: 'Product name', initialValue: manifest.name ?? path.basename(projectRoot) });
	const description = await prompter.text({ message: 'Product description', initialValue: manifest.description ?? '' });
	const language = await prompter.text({ message: 'Report language (code)', initialValue: DEFAULT_LANGUAGE });
	const languageName = await prompter.text({
		message: 'Report language name',
		initialValue: language === DEFAULT_LANGUAGE ? DEFAULT_LANGUAGE_NAME : languageNameOf(language),
	});
	return { name, description, language, languageName };
}

interface Questions {
	detected: Detected;
	prompter: Prompter;
	projectRoot: string;
}

export async function askInitAnswers({ detected, prompter, projectRoot }: Questions) {
	const answers: InitAnswers = await askProduct(projectRoot, prompter);
	const options = TRACKER_CHOICES.map((value) => ({ value, label: value }));
	answers.tracker = await prompter.select({ message: 'Issue tracker', initialValue: DEFAULT_TRACKER, options });
	if (answers.tracker !== DEFAULT_TRACKER) {
		answers.team = await prompter.text({ message: 'Team or project key', initialValue: 'my-team' });
	}
	const initialValue = answers.tracker === DEFAULT_TRACKER ? 'TASK-' : 'TKT-';
	answers.issuePrefix = await prompter.text({ message: 'Issue id prefix, for example TKT-', initialValue });
	answers.baseBranch = await askBaseBranch(detected, prompter);
	return answers;
}

export function applyInitAnswers(projectRoot: string, detected: Detected, answers: InitAnswers) {
	const file = path.join(projectRoot, BINDING_FILE);
	const doc = readMigratedDocument(projectRoot);
	const hasTestScript = readJson(path.join(projectRoot, 'package.json'))?.scripts?.test !== undefined;
	setInitValues(doc, { detected, answers, hasTestScript });
	parseProjectBinding(doc.toString());
	writeFileSync(file, doc.toString());
}
