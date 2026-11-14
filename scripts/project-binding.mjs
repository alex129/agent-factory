import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	BindingShapeError,
	mappingScalarList,
	mappingScalars,
	PROJECT_BINDING_FILE,
	sequenceItemScalarLists,
	sequenceItemScalars,
} from './binding-text-reader.mjs';

export { PROJECT_BINDING_FILE };
export const HARNESS_ENVIRONMENT_ID = 'harness';
export const HARNESS_ENVIRONMENT_PATHS = [
	'harness/',
	'scripts/harness/',
	'.agents/skills/',
	'.claude/routines/',
	'docs/harness/',
	'harness/skill-evals/',
];

export const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RANK_SEPARATOR = ' → ';
const SAME_RANK_SEPARATOR = ' / ';

const TOML_BREAKING_SEQUENCE = "'''";
const PROJECT_TOKEN = /\{\{project:([^}]*)\}\}/g;
const PROJECT_BLOCK_LINE = /^\{\{project-block:(.*)\}\}$/;
const ANY_TOKEN = /\{\{[^{}]*\}\}/g;
const LIST_SEPARATOR = ', ';
const LITERAL_ENVIRONMENT_FIELDS = ['id', 'label', 'tasks_rank'];
const ENVIRONMENT_PATHS_FIELD = 'paths';
const REGISTRY_FILES_FIELD = 'registry_files';
const GROUP_SHAPE_SINCE_FIELD = 'group_shape_since';
const LITERAL_TELEMETRY_FIELDS = ['receiver_id', 'events_log'];
const LITERAL_ONLY_PROBLEM = 'must be a literal value, not a {{project:…}} reference: a dependency-free reader reads it';

const STRING = { type: 'string' };
const NUMBER = { type: 'number' };
const BOOLEAN = { type: 'boolean' };
const OBJECT = { type: 'object' };
const STRINGS = { type: 'list', of: STRING };
const NON_EMPTY_STRING = { type: 'non-empty-string' };
const ISO_DATE = { type: 'iso-date' };
const RULE_APP_RANK = { type: 'rule-app-rank' };
const ISO_DATE_FORMAT = /^(\d{4})-(\d{2})-(\d{2})$/;

function shape(fields) {
	return { type: 'object', fields };
}

function listOf(of, idKey) {
	return { type: 'list', of, idKey };
}

const ENVIRONMENT_SCHEMA = shape({
	id: STRING,
	label: STRING,
	tasks_rank: NUMBER,
	explore_signal: STRING,
	paths: STRINGS,
	docs: shape({ path: STRING, read_in_full: STRINGS, conventions: STRING }),
	skills: listOf(shape({ topic: STRING, names: STRINGS })),
	test_command: STRING,
	scoped_checks: STRINGS,
	batch: shape({ green_batches: STRING, strategy: STRING, parallel: STRING }),
	rules_app: RULE_APP_RANK,
	security_review: BOOLEAN,
	domain_design_paths: STRINGS,
	domain_design_skills: STRINGS,
	ui: OBJECT,
	tests: OBJECT,
});

const VERIFICATION_SCHEMA = shape({
	backend_unit: STRING,
	backend_integration: STRING,
	web_typecheck_lint: STRING,
	web_unit: STRING,
	web_e2e: STRING,
	web_e2e_full_suite_minutes: NUMBER,
	e2e_backend_port: NUMBER,
	e2e_web_port: NUMBER,
	e2e_timeout_ms: NUMBER,
	mobile: STRING,
	shared: STRING,
	e2e_stability_lint: STRING,
	ui_evidence_lint: STRING,
	dist_packages: STRINGS,
	dist_build: STRING,
	stub_search_roots: STRINGS,
	burn_in_backend: STRING,
	burn_in_web: STRING,
	burn_in_mobile: STRING,
});

const TESTS_SCHEMA = shape({
	red: STRINGS,
	close: STRINGS,
	support: STRINGS,
	burn_in_workflow: STRING,
	ui_evidence_dir: STRING,
	verification: VERIFICATION_SCHEMA,
});

const MIGRATIONS_SCHEMA = shape({
	tool: STRING,
	folder: STRING,
	migration_file: STRING,
	lock_file: STRING,
	applied_table: STRING,
	schema: STRING,
	seed: STRING,
	codec: STRING,
	codec_skill: STRING,
	migrate_command: STRING,
	skill: STRING,
	rollback_runbook: STRING,
	rollback_runbook_url: STRING,
});

const BINDING_SCHEMA = shape({
	product: shape({ name: STRING, description: STRING, agents_title: STRING, per_developer_connectors: STRINGS }),
	environments: listOf(ENVIRONMENT_SCHEMA, 'id'),
	test_commands: listOf(shape({ label: STRING, command: STRING })),
	tests: TESTS_SCHEMA,
	migrations: MIGRATIONS_SCHEMA,
	ci: shape({ forge: STRING, forge_connector: STRING }),
	graph: OBJECT,
	conventions: STRINGS,
	code_roots: STRINGS,
	tracker: shape({ name: STRING, issue_prefix: STRING, connector: STRING }),
	reports: OBJECT,
	review_seal: shape({ excluded_paths: STRINGS }),
	telemetry: shape({ receiver_id: STRING, events_log: STRING, cost_budget: shape({ S: NUMBER, M: NUMBER, L: NUMBER }) }),
	openspec: shape({
		schema: STRING,
		context: STRING,
		registry_files: listOf(NON_EMPTY_STRING),
		group_shape_since: ISO_DATE,
		rules: shape({ proposal: STRINGS, design: STRINGS, tasks: STRINGS }),
	}),
});

const TYPE_NAMES = {
	string: 'a string',
	number: 'a number',
	boolean: 'a boolean',
	object: 'a mapping',
	list: 'a list',
	'non-empty-string': 'a non-empty string',
	'iso-date': 'a YYYY-MM-DD calendar date',
	'rule-app-rank': 'false or a non-negative integer (the rule-app rank)',
};

function isPlainObject(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isCalendarDate(value) {
	if (typeof value !== 'string') return false;
	const parts = value.match(ISO_DATE_FORMAT);
	if (parts === null) return false;
	const [year, month, day] = parts.slice(1).map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function hasType(value, type) {
	if (type === 'list') return Array.isArray(value);
	if (type === 'object') return isPlainObject(value);
	if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
	if (type === 'non-empty-string') return typeof value === 'string' && value !== '';
	if (type === 'iso-date') return isCalendarDate(value);
	if (type === 'rule-app-rank') return value === false || (Number.isInteger(value) && value >= 0);
	return typeof value === type;
}

function bindingError(keyPath, problem) {
	return new Error(`${PROJECT_BINDING_FILE}: ${keyPath} ${problem}`);
}

function childPath(parent, key) {
	return parent === '' ? key : `${parent}.${key}`;
}

function itemPath(parent, item, index, idKey) {
	const id = idKey !== undefined && isPlainObject(item) && typeof item[idKey] === 'string' ? item[idKey] : String(index);
	return `${parent}[${id}]`;
}

function validateAgainst(value, schema, keyPath) {
	if (!hasType(value, schema.type)) throw bindingError(keyPath, `must be ${TYPE_NAMES[schema.type]}`);
	if (schema.fields !== undefined) {
		for (const [key, fieldSchema] of Object.entries(schema.fields)) {
			const fieldPath = childPath(keyPath, key);
			if (!(key in value)) throw bindingError(fieldPath, 'is missing');
			validateAgainst(value[key], fieldSchema, fieldPath);
		}
	}
	if (schema.of !== undefined) {
		value.forEach((item, index) => {
			validateAgainst(item, schema.of, itemPath(keyPath, item, index, schema.idKey));
		});
	}
}

function assertNoTomlBreakingValue(value, keyPath) {
	if (typeof value === 'string') {
		if (value.includes(TOML_BREAKING_SEQUENCE)) {
			throw bindingError(keyPath, `contains ${TOML_BREAKING_SEQUENCE}, which would break a Codex TOML output`);
		}
		return;
	}
	if (Array.isArray(value)) {
		value.forEach((item, index) => {
			assertNoTomlBreakingValue(item, itemPath(keyPath, item, index, 'id'));
		});
		return;
	}
	if (isPlainObject(value)) {
		for (const [key, child] of Object.entries(value)) assertNoTomlBreakingValue(child, childPath(keyPath, key));
	}
}

export function validateProjectBinding(binding) {
	if (!isPlainObject(binding)) throw bindingError('the binding', 'must be a mapping');
	validateAgainst(binding, BINDING_SCHEMA, '');
	assertNoTomlBreakingValue(binding, '');
}

function parseYamlText(text) {
	const { parse } = createRequire(import.meta.url)('yaml');
	return parse(text);
}

function holdsReference(value) {
	return typeof value === 'string' && new RegExp(PROJECT_TOKEN.source).test(value);
}

function assertLiteralValues(binding) {
	const literalValues = [
		...(Array.isArray(binding?.environments) ? binding.environments : []).flatMap((environment, index) =>
			LITERAL_ENVIRONMENT_FIELDS.map((field) => [`${itemPath('environments', environment, index, 'id')}.${field}`, environment?.[field]]),
		),
		...(Array.isArray(binding?.environments) ? binding.environments : []).flatMap((environment, index) =>
			(Array.isArray(environment?.paths) ? environment.paths : []).map((value, pathIndex) => [
				`${itemPath('environments', environment, index, 'id')}.paths[${pathIndex}]`,
				value,
			]),
		),
		...LITERAL_TELEMETRY_FIELDS.map((field) => [`telemetry.${field}`, binding?.telemetry?.[field]]),
		...(Array.isArray(binding?.openspec?.registry_files) ? binding.openspec.registry_files : []).map((value, index) => [
			`openspec.registry_files[${index}]`,
			value,
		]),
		['openspec.group_shape_since', binding?.openspec?.group_shape_since],
		...(Array.isArray(binding?.review_seal?.excluded_paths) ? binding.review_seal.excluded_paths : []).map((value, index) => [
			`review_seal.excluded_paths[${index}]`,
			value,
		]),
	];
	for (const [keyPath, value] of literalValues) {
		if (holdsReference(value)) throw bindingError(keyPath, LITERAL_ONLY_PROBLEM);
	}
}

export function resolveBindingReferences(binding) {
	const chain = [];
	const resolveText = (text, keyPath) =>
		text.replace(PROJECT_TOKEN, (token, dottedKey) => {
			if (chain.includes(dottedKey)) throw bindingError(keyPath, `references ${token} in a cycle: ${[...chain, dottedKey].join(' → ')}`);
			let target;
			try {
				target = resolveProjectKey(binding, dottedKey);
			} catch (error) {
				throw bindingError(keyPath, `cannot resolve ${token}: ${error.message}`);
			}
			chain.push(dottedKey);
			const resolved = resolveText(target, dottedKey);
			chain.pop();
			return resolved;
		});
	const resolveValue = (value, keyPath) => {
		if (typeof value === 'string') return resolveText(value, keyPath);
		if (Array.isArray(value)) return value.map((item, index) => resolveValue(item, itemPath(keyPath, item, index, 'id')));
		if (isPlainObject(value))
			return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolveValue(child, childPath(keyPath, key))]));
		return value;
	};
	return resolveValue(binding, '');
}

export function parseProjectBinding(text) {
	const raw = parseYamlText(text);
	if (!isPlainObject(raw)) throw bindingError('the binding', 'must be a mapping');
	assertLiteralValues(raw);
	const binding = resolveBindingReferences(raw);
	validateProjectBinding(binding);
	return binding;
}

export function loadProjectBinding(repoRoot) {
	const file = path.join(repoRoot, PROJECT_BINDING_FILE);
	if (!fs.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
	return parseProjectBinding(fs.readFileSync(file, 'utf8'));
}

const repositoryBindingCache = new Map();

export function loadRepositoryBinding() {
	if (!repositoryBindingCache.has(REPOSITORY_ROOT)) repositoryBindingCache.set(REPOSITORY_ROOT, loadProjectBinding(REPOSITORY_ROOT));
	return repositoryBindingCache.get(REPOSITORY_ROOT);
}

function readEnvironmentEntries(text) {
	try {
		return sequenceItemScalars(text, 'environments', LITERAL_ENVIRONMENT_FIELDS).map((entry, index) => {
			const rank = Number(entry.tasks_rank);
			if (!Number.isInteger(rank)) throw new BindingShapeError(`environments[${entry.id}].tasks_rank is not an integer (item ${index + 1})`);
			return { id: entry.id, label: entry.label, tasks_rank: rank };
		});
	} catch (error) {
		if (!(error instanceof BindingShapeError)) throw error;
		throw new Error(
			`${PROJECT_BINDING_FILE}: environments is not a list of entries with ${LITERAL_ENVIRONMENT_FIELDS.join(', ')} (${error.message})`,
		);
	}
}

const repositoryEnvironmentCache = new Map();

export function loadRepositoryEnvironmentBinding() {
	if (!repositoryEnvironmentCache.has(REPOSITORY_ROOT)) {
		const file = path.join(REPOSITORY_ROOT, PROJECT_BINDING_FILE);
		if (!fs.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${REPOSITORY_ROOT}`);
		repositoryEnvironmentCache.set(REPOSITORY_ROOT, { environments: readEnvironmentEntries(fs.readFileSync(file, 'utf8')) });
	}
	return repositoryEnvironmentCache.get(REPOSITORY_ROOT);
}

function readEnvironmentPaths(text) {
	try {
		const entries = readEnvironmentEntries(text);
		const pathLists = sequenceItemScalarLists(text, 'environments', ENVIRONMENT_PATHS_FIELD);
		return entries.map((entry, index) => ({ ...entry, paths: pathLists[index] }));
	} catch (error) {
		if (!(error instanceof BindingShapeError)) throw error;
		throw new Error(`${PROJECT_BINDING_FILE}: environments is not a list of entries with ${ENVIRONMENT_PATHS_FIELD} (${error.message})`);
	}
}

const repositoryEnvironmentPathsCache = new Map();

export function loadRepositoryEnvironmentPaths() {
	if (!repositoryEnvironmentPathsCache.has(REPOSITORY_ROOT)) {
		const file = path.join(REPOSITORY_ROOT, PROJECT_BINDING_FILE);
		if (!fs.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${REPOSITORY_ROOT}`);
		const environments = environmentsByTasksRank({ environments: readEnvironmentPaths(fs.readFileSync(file, 'utf8')) });
		repositoryEnvironmentPathsCache.set(REPOSITORY_ROOT, [
			...environments.map(({ id, paths }) => ({ id, paths })),
			{ id: HARNESS_ENVIRONMENT_ID, paths: HARNESS_ENVIRONMENT_PATHS },
		]);
	}
	return repositoryEnvironmentPathsCache.get(REPOSITORY_ROOT);
}

export function environmentsByTasksRank(binding) {
	return [...binding.environments].sort((first, second) => first.tasks_rank - second.tasks_rank);
}

export function environmentSectionOrder(binding) {
	const ranks = [...new Set(binding.environments.map((environment) => environment.tasks_rank))].sort((first, second) => first - second);
	return ranks
		.map((rank) =>
			binding.environments
				.filter((environment) => environment.tasks_rank === rank)
				.map((environment) => environment.label)
				.join(SAME_RANK_SEPARATOR),
		)
		.join(RANK_SEPARATOR);
}

function readGroupShapeKeys(text) {
	try {
		return {
			registry_files: mappingScalarList(text, 'openspec', REGISTRY_FILES_FIELD),
			group_shape_since: mappingScalars(text, 'openspec', [GROUP_SHAPE_SINCE_FIELD])[GROUP_SHAPE_SINCE_FIELD],
		};
	} catch (error) {
		if (!(error instanceof BindingShapeError)) throw error;
		throw new Error(`${PROJECT_BINDING_FILE}: openspec has no ${REGISTRY_FILES_FIELD} list and ${GROUP_SHAPE_SINCE_FIELD} date (${error.message})`);
	}
}

const repositoryTasksBindingCache = new Map();

export function loadRepositoryTasksBinding() {
	if (!repositoryTasksBindingCache.has(REPOSITORY_ROOT)) {
		const file = path.join(REPOSITORY_ROOT, PROJECT_BINDING_FILE);
		if (!fs.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${REPOSITORY_ROOT}`);
		const text = fs.readFileSync(file, 'utf8');
		repositoryTasksBindingCache.set(REPOSITORY_ROOT, { environments: readEnvironmentPaths(text), openspec: readGroupShapeKeys(text) });
	}
	return repositoryTasksBindingCache.get(REPOSITORY_ROOT);
}

function isScalar(value) {
	return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function isEntryList(value) {
	return Array.isArray(value) && value.every((item) => isPlainObject(item) && typeof item.id === 'string');
}

function childOf(value, segment) {
	if (isPlainObject(value) && segment in value) return { found: true, child: value[segment] };
	if (isEntryList(value)) {
		const entry = value.find((item) => item.id === segment);
		if (entry !== undefined) return { found: true, child: entry };
	}
	return { found: false };
}

export function resolveProjectKey(binding, dottedKey) {
	let value = binding;
	for (const segment of dottedKey.split('.')) {
		const step = childOf(value, segment);
		if (!step.found) throw new Error(`unknown project key "${dottedKey}"`);
		value = step.child;
	}
	if (isScalar(value)) return String(value);
	if (Array.isArray(value) && value.every(isScalar)) return value.map(String).join(LIST_SEPARATOR);
	throw new Error(`project key "${dottedKey}" is not a scalar or a list of scalars`);
}

export function renderProjectTokens(text, binding, file) {
	return text.replace(PROJECT_TOKEN, (token, dottedKey) => {
		try {
			return resolveProjectKey(binding, dottedKey);
		} catch (error) {
			throw new Error(`${file}: cannot resolve ${token}: ${error.message}`);
		}
	});
}

function leadingWhitespace(line) {
	return line.slice(0, line.length - line.trimStart().length);
}

export function indentBlock(block, indent) {
	if (indent === '') return block;
	return block
		.split('\n')
		.map((line) => (line === '' ? '' : `${indent}${line}`))
		.join('\n');
}

export function renderProjectBlocks(text, binding, blockRenderers, file) {
	return text
		.split('\n')
		.map((line) => {
			const match = line.trim().match(PROJECT_BLOCK_LINE);
			if (match === null) return line;
			const name = match[1];
			if (!Object.hasOwn(blockRenderers, name)) throw new Error(`${file}: unknown project block {{project-block:${name}}}`);
			return indentBlock(blockRenderers[name](binding), leadingWhitespace(line));
		})
		.join('\n');
}

export function findUnresolvedTokens(text) {
	return text.match(ANY_TOKEN) ?? [];
}

export function assertTokensResolved(text, file) {
	const tokens = findUnresolvedTokens(text);
	if (tokens.length > 0) throw new Error(`${file}: unresolved token(s) ${[...new Set(tokens)].join(', ')}`);
}
