import { type Document, isNode } from 'yaml';
import { UNIT_TEST_ID } from '../scripts/project-binding.ts';
import { type Detected, deriveTelemetry } from './project-values.ts';

const TRACKERS: Record<string, { name: string; connector: string }> = {
	linear: { name: 'Linear', connector: 'linear' },
	github: { name: 'GitHub Issues', connector: 'github' },
	jira: { name: 'Jira', connector: 'jira' },
};
const OPERATIONS = ['read', 'children', 'find', 'set_state', 'create'] as const;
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

export const DEFAULT_LANGUAGE = 'en';
export const DEFAULT_LANGUAGE_NAME = 'English';
export const DEFAULT_TRACKER = 'none';
export const TRACKER_CHOICES = [DEFAULT_TRACKER, ...Object.keys(TRACKERS)];

export interface InitAnswers {
	name?: string;
	description?: string;
	language?: string;
	languageName?: string;
	tracker?: string;
	team?: string;
	issuePrefix?: string;
	baseBranch?: string;
}

export function defaultInitAnswers(): InitAnswers {
	return { language: DEFAULT_LANGUAGE, languageName: DEFAULT_LANGUAGE_NAME, tracker: DEFAULT_TRACKER };
}

export function languageNameOf(code: string) {
	try {
		return new Intl.DisplayNames([DEFAULT_LANGUAGE], { type: 'language' }).of(code) ?? code;
	} catch {
		return code;
	}
}

function currentValue(doc: Document, keys: (string | number)[]) {
	const node = doc.getIn(keys);
	return isNode(node) ? node.toJSON() : node;
}

function setValue(doc: Document, keys: (string | number)[], value: unknown) {
	if (value === undefined || value === '') return;
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		for (const [key, child] of Object.entries(value)) setValue(doc, [...keys, key], child);
		return;
	}
	if (JSON.stringify(currentValue(doc, keys)) === JSON.stringify(value)) return;
	doc.setIn(keys, value);
}

function trackerValues(answers: InitAnswers, current: { issue_prefix?: string }) {
	if (answers.tracker === undefined) return {};
	const isFiles = answers.tracker === DEFAULT_TRACKER;
	const { issuePrefix = current.issue_prefix } = answers;
	const identity = isFiles ? FILE_TRACKER : TRACKERS[answers.tracker];
	const operations = Object.fromEntries(
		OPERATIONS.map((operation) => [operation, isFiles ? FILE_TRACKER[operation] : `${operation} with the ${identity?.name} connector`]),
	);
	return {
		name: identity?.name,
		connector: identity?.connector,
		team: isFiles ? FILE_TRACKER.team : answers.team,
		issue_prefix: issuePrefix,
		branch_prefix: issuePrefix?.toLowerCase(),
		...operations,
	};
}

function setUnitRunFile(doc: Document, runFile: string) {
	const tests = currentValue(doc, ['environments', 0, 'tests']);
	const index = Array.isArray(tests) ? tests.findIndex((test) => test?.id === UNIT_TEST_ID) : -1;
	if (index >= 0) setValue(doc, ['environments', 0, 'tests', index, 'run_file'], runFile);
}

interface Choices {
	detected: Detected;
	answers: InitAnswers;
	hasTestScript: boolean;
}

export function setInitValues(doc: Document, { detected, answers, hasTestScript }: Choices) {
	setValue(doc, [], detected.binding);
	const manager = detected.binding.toolchain?.package_manager;
	if (manager !== undefined && hasTestScript) setUnitRunFile(doc, `${manager} run test -- <file>`);
	setValue(doc, ['product'], { name: answers.name, description: answers.description });
	setValue(doc, ['product', 'agents_title'], answers.name);
	if (answers.name) setValue(doc, ['telemetry'], deriveTelemetry(answers.name));
	setValue(doc, ['reports'], { language: answers.language, language_name: answers.languageName });
	const currentTracker = currentValue(doc, ['tracker']) ?? {};
	setValue(doc, ['tracker'], trackerValues(answers, currentTracker));
	setValue(doc, ['ci', 'base_branch'], answers.baseBranch);
}
