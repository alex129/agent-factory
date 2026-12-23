// biome-ignore lint/style/noExcessiveLinesPerFile: pre-existing: removed by the refactor issue
import fs from 'node:fs';
import path from 'node:path';
import { isMap, isScalar as isYamlScalar, isSeq, parse as parseYamlText, parseDocument, YAMLMap } from 'yaml';
import { repositoryRoot } from '../hooks/lib/project-root.mjs';
import { PROJECT_BINDING_FILE } from './binding-text-reader.mjs';

export { PROJECT_BINDING_FILE };
export const HARNESS_ENVIRONMENT_ID = 'harness';
export const HARNESS_ENVIRONMENT_PATHS = ['harness/', 'agent-factory/', '.agent-factory/', '.agents/skills/', '.claude/routines/'];

const TOML_BREAKING_SEQUENCE = "'''";
const PROJECT_TOKEN = /\{\{project:([^}]*)\}\}/g;
const PROJECT_BLOCK_LINE = /^\{\{project-block:(.*)\}\}$/;
const PROJECT_IF_LINE = /^(\s*)\{\{project-if:([^}]*)\}\} (.*)$/;
const PROJECT_UNLESS_LINE = /^(\s*)\{\{project-unless:([^}]*)\}\} (.*)$/;
const PROJECT_SLOT_TOKEN = /\{\{project-slot:([a-z0-9-]+)\}\}/g;
const PROJECT_SLOT_LINE = /^\s*\{\{project-slot:([a-z0-9-]+)\}\}\s*$/;
const ANY_TOKEN = /\{\{[^{}]*\}\}/g;
const LIST_SEPARATOR = ', ';
const LITERAL_ENVIRONMENT_FIELDS = ['id', 'label', 'tasks_rank'];
const LITERAL_TELEMETRY_FIELDS = ['receiver_id', 'events_log'];
const LITERAL_ONLY_PROBLEM = 'must be a literal value, not a {{project:…}} reference: a dependency-free reader reads it';

const STRING = { type: 'string' };
const NUMBER = { type: 'number' };
const BOOLEAN = { type: 'boolean' };
const OBJECT = { type: 'object' };
const STRINGS = { type: 'list', of: STRING };
const RULE_APP_RANK = { type: 'rule-app-rank' };

function shape(fields) {
	return { type: 'object', fields };
}

function listOf(of, idKey) {
	return { type: 'list', of, idKey };
}

function strictShape(fields) {
	return { type: 'object', fields, strict: true };
}

function optional(schema) {
	return { ...schema, optional: true };
}

const ENVIRONMENT_SCHEMA = strictShape({
	id: STRING,
	label: STRING,
	tasks_rank: NUMBER,
	explore_signal: STRING,
	paths: STRINGS,
	docs: shape({ path: STRING, read_in_full: STRINGS, conventions: STRING }),
	skills: listOf(shape({ topic: STRING, names: STRINGS })),
	test_command: STRING,
	checks: optional(STRINGS),
	batch: shape({ green_batches: STRING, strategy: STRING, parallel: STRING }),
	rules_app: RULE_APP_RANK,
	security_review: BOOLEAN,
	domain_design_paths: STRINGS,
	domain_design_skills: STRINGS,
	ui: optional(shape({ source: STRING })),
	tests: OBJECT,
});

const VERIFICATION_SCHEMA = shape({
	package_typecheck: STRING,
	dist_packages: STRINGS,
	dist_build: optional(STRING),
	harness_build: optional(STRING),
	harness_check: optional(STRING),
	harness_test: optional(STRING),
	harness: optional(STRING),
});

const TEST_KIND_SCHEMA = shape({
	id: STRING,
	environment: STRING,
	files: STRINGS,
	skill: STRING,
	run: STRING,
	dir: optional(STRING),
	before: optional(STRINGS),
	checks: optional(STRINGS),
	captures: BOOLEAN,
	in_session: BOOLEAN,
});

const TESTS_SCHEMA = strictShape({
	unit: shape({ files: STRINGS, run_file: STRING }),
	support: STRINGS,
	ui_evidence_dir: STRING,
	services_check: optional(STRING),
	kinds: listOf(TEST_KIND_SCHEMA, 'id'),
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

export const HOOKS_BINDING_SCHEMA = optional(
	strictShape({
		session_start: optional(STRINGS),
		stop: optional(STRINGS),
		global: optional(STRINGS),
		roles: optional({ type: 'map', of: STRINGS }),
	}),
);

const BINDING_SCHEMA = shape({
	hooks: HOOKS_BINDING_SCHEMA,
	harness: optional(shape({ docs: shape({ path: STRING, read_in_full: STRINGS }) })),
	product: shape({ name: STRING, description: STRING, agents_title: STRING, per_developer_connectors: STRINGS }),
	toolchain: shape({ package_manager: STRING, unit_test_runner: STRING }),
	environments: listOf(ENVIRONMENT_SCHEMA, 'id'),
	test_commands: listOf(shape({ label: STRING, command: STRING })),
	tests: TESTS_SCHEMA,
	migrations: MIGRATIONS_SCHEMA,
	ci: shape({ forge: STRING, forge_connector: STRING }),
	permissions: optional(shape({ deny: optional({ type: 'list', of: { type: 'string', nonEmpty: true } }) })),
	graph: optional(
		strictShape({
			setup: optional(STRING),
			install: optional(STRING),
			install_fallback: optional(STRING),
			covers: optional(STRING),
		}),
	),
	conventions: STRINGS,
	code_roots: STRINGS,
	role_skills: { type: 'map', of: STRINGS, optional: true },
	role_batch_skills: { type: 'map', of: { type: 'map', of: STRINGS }, optional: true },
	tracker: shape({
		name: STRING,
		issue_prefix: STRING,
		connector: STRING,
		project: { ...STRING, optional: true },
		read: STRING,
		children: STRING,
		find: STRING,
		set_state: STRING,
		create: STRING,
	}),
	reports: shape({ templates: shape({ doubt: STRING }) }),
	telemetry: shape({ receiver_id: STRING, events_log: STRING }),
});

function collectOptionalKeys(schema, keyPath, keys) {
	if (schema.fields !== undefined) {
		for (const [key, fieldSchema] of Object.entries(schema.fields)) {
			const fieldPath = childPath(keyPath, key);
			if (fieldSchema.optional === true) keys.push(fieldPath);
			collectOptionalKeys(fieldSchema, fieldPath, keys);
		}
	}
	if (schema.type === 'list' && schema.of !== undefined) collectOptionalKeys(schema.of, `${keyPath}[]`, keys);
}

export function optionalBindingKeys() {
	const keys = [];
	collectOptionalKeys(BINDING_SCHEMA, '', keys);
	return keys;
}

export const RETIRED_KEYS = [
	{ key: 'environments[].scoped_checks', renamedTo: 'checks' },
	{ key: 'environments[].ui.evidence', hint: 'removed: declare UI-evidence runs as a `tests.kinds` entry with `captures: true`', decide: true },
	{ key: 'tests.red', hint: "removed: declare the project's test runs in `tests.kinds`", decide: true },
	{ key: 'tests.close', hint: "removed: declare the project's test runs in `tests.kinds`", decide: true },
	{ key: 'tests.verification.backend_unit', hint: "removed: declare the run in `tests.kinds` or the environment's `checks`", decide: true },
	{ key: 'tests.verification.web_unit', hint: "removed: declare the run in `tests.kinds` or the environment's `checks`", decide: true },
	{ key: 'tests.verification.shared', hint: "removed: declare the run in `tests.kinds` or the environment's `checks`", decide: true },
	{ key: 'tests.verification.web_typecheck_lint', hint: "removed: declare the run in `tests.kinds` or the environment's `checks`", decide: true },
	{ key: 'tests.verification.unit_file_run', renamedTo: 'tests.unit.run_file' },
	{ key: 'tests.verification.stub_search_roots', hint: 'removed: delete it' },
	{ key: 'tests.verification.root_typecheck', hint: 'removed: delete it' },
	{ key: 'tests.verification.package_filter_aliases', hint: 'removed: delete it' },
	{ key: 'tests.verification.unit_project_alias', hint: 'removed: delete it' },
	{ key: 'graph.unpack', renamedTo: 'graph.setup' },
	{ key: 'graph.branch', hint: 'removed: `graph.setup` says how to obtain the graph' },
	{ key: 'graph.local', hint: 'removed: `graph.setup` says how to obtain the graph' },
	{ key: 'ci.watch_runner', hint: 'removed: the core runs its own watcher' },
];

const RETIRED_DEFAULTS = [
	{
		key: 'reports.texts.review_approved',
		previous: ['Approved by the panel at <sha> (<n> rounds). Commits after <sha> were not reviewed by the panel.'],
	},
	{
		key: 'reports.templates.follow_up',
		previous: [
			[
				'### N. <short title> (<report and finding, or file:line and evidence>)',
				'What: 1–2 lines and a concrete example.',
				'Why not here: <the hard signal that applies>.',
				'Options (best first):',
				'  a) <option> — Recommended. Size <S/M/L>.',
				'  b) <option>. Size <…>.',
				'Decide: answer "implement follow-up N" to do it in this PR, "create the issue" to open it or "do nothing" to drop it; without an answer nothing is created.',
			].join('\n'),
		],
	},
	{
		key: 'reports.templates.rollback',
		previous: ['**Level: none** — the fixture has no migrations\n\nRollback procedure: revert the commit.'],
	},
];

const UNKNOWN_KEY_HINTS = Object.fromEntries(
	RETIRED_KEYS.map((retired) => [retired.key, retired.renamedTo === undefined ? retired.hint : `renamed to \`${retired.renamedTo}\``]),
);

export function retiredKeyHint(key) {
	return UNKNOWN_KEY_HINTS[key];
}

const MISSING_KEY_HINTS = {
	'environments[].ui.source': "the environment's UI source folder, e.g. `apps/web/src`; an environment with no UI drops `ui`",
	'reports.templates.doubt': 'add reports.templates.doubt; see the template project.yaml',
};

const HARNESS_DOCS_FIX =
	'add harness.docs (path: .agent-factory/core/, read_in_full: [README.md]) to harness/project.yaml; `agent-factory update` adds it when the harness section is missing';

const TYPE_NAMES = {
	string: 'a string',
	number: 'a number',
	boolean: 'a boolean',
	object: 'a mapping',
	list: 'a list',
	map: 'a mapping',
	'rule-app-rank': 'false or a non-negative integer (the rule-app rank)',
};

function isPlainObject(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasType(value, type) {
	if (type === 'list') return Array.isArray(value);
	if (type === 'object' || type === 'map') return isPlainObject(value);
	if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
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

function unknownKeyProblem(keyPath) {
	const hint = UNKNOWN_KEY_HINTS[keyPath.replace(/\[[^\]]*\]/g, '[]')];
	return hint === undefined ? 'is not a known key' : `is not a known key — ${hint}`;
}

function missingKeyProblem(keyPath) {
	const hint = MISSING_KEY_HINTS[keyPath.replace(/\[[^\]]*\]/g, '[]')];
	return hint === undefined ? 'is missing' : `is missing — ${hint}`;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
// biome-ignore lint/complexity/useMaxParams: pre-existing: removed by the refactor issue
function validateAgainst(value, schema, keyPath, problems, inheritedStrict = false) {
	if (!hasType(value, schema.type)) {
		problems.push(bindingError(keyPath, `must be ${TYPE_NAMES[schema.type]}`).message);
		return;
	}
	if (schema.nonEmpty === true && value.trim() === '') {
		problems.push(bindingError(keyPath, 'must not be empty').message);
		return;
	}
	const strict = inheritedStrict || schema.strict === true;
	if (schema.fields !== undefined) {
		if (strict) {
			const unknownKeys = Object.keys(value)
				.filter((key) => !Object.hasOwn(schema.fields, key))
				.sort();
			for (const key of unknownKeys) {
				const unknownPath = childPath(keyPath, key);
				problems.push(bindingError(unknownPath, unknownKeyProblem(unknownPath)).message);
			}
		}
		for (const [key, fieldSchema] of Object.entries(schema.fields)) {
			const fieldPath = childPath(keyPath, key);
			if (!(key in value)) {
				if (fieldSchema.optional !== true) problems.push(bindingError(fieldPath, missingKeyProblem(fieldPath)).message);
				continue;
			}
			validateAgainst(value[key], fieldSchema, fieldPath, problems, strict);
		}
	}
	if (schema.of !== undefined && schema.type === 'map') {
		for (const [key, item] of Object.entries(value)) validateAgainst(item, schema.of, childPath(keyPath, key), problems, strict);
	} else if (schema.of !== undefined) {
		value.forEach((item, index) => {
			validateAgainst(item, schema.of, itemPath(keyPath, item, index, schema.idKey), problems, strict);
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
	const problems = [];
	validateAgainst(binding, BINDING_SCHEMA, '', problems);
	const fixes = [];
	if (binding.tests?.verification?.harness !== undefined && binding.harness === undefined) {
		problems.push(bindingError('harness.docs', 'is missing, required when tests.verification.harness is set').message);
		fixes.push(HARNESS_DOCS_FIX);
	}
	if (problems.length > 0) {
		const error = new Error(problems.join('\n'));
		if (fixes.length > 0) error.fix = fixes.join('\n');
		throw error;
	}
	assertNoTomlBreakingValue(binding, '');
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

export function harnessCommandWithoutTest({ harness, harness_test: test }) {
	const suffix = ` && ${test}`;
	return test !== undefined && harness?.endsWith(suffix) ? harness.slice(0, -suffix.length) : undefined;
}

export function loadProjectBinding(repoRoot) {
	const file = path.join(repoRoot, PROJECT_BINDING_FILE);
	if (!fs.existsSync(file)) throw new Error(`${PROJECT_BINDING_FILE} does not exist under ${repoRoot}`);
	const text = fs.readFileSync(file, 'utf8');
	try {
		parseYamlText(text);
	} catch (error) {
		throw new Error(`${PROJECT_BINDING_FILE}: ${error.message}`);
	}
	return parseProjectBinding(text);
}

function addMissingDefaults(doc, defaultsMap, parentPath, changes) {
	for (const pair of defaultsMap.items) {
		const keyPath = [...parentPath, String(pair.key.value ?? pair.key)];
		if (!doc.hasIn(keyPath)) {
			doc.setIn(keyPath, pair.value);
			changes.push(`added ${keyPath.join('.')}`);
		} else if (isMap(pair.value) && isMap(doc.getIn(keyPath, true))) {
			addMissingDefaults(doc, pair.value, keyPath, changes);
		}
	}
}

function findRetiredKey(doc, segments) {
	const found = [];
	const walk = (node, rest, nodePath, labels) => {
		if (!isMap(node)) return;
		const [segment, ...tail] = rest;
		const isList = segment.endsWith('[]');
		const name = isList ? segment.slice(0, -2) : segment;
		if (!node.has(name)) return;
		const child = node.get(name, true);
		const childPath = [...nodePath, name];
		if (isList) {
			if (!isSeq(child)) return;
			child.items.forEach((item, index) => {
				const id = isMap(item) ? item.get('id') : undefined;
				walk(item, tail, [...childPath, index], [...labels, `${name}[${id ?? index}]`]);
			});
			return;
		}
		if (tail.length === 0) found.push({ path: childPath, holderPath: nodePath, label: [...labels, name].join('.') });
		else walk(child, tail, childPath, [...labels, name]);
	};
	walk(doc.contents, segments, [], []);
	return found;
}

function rewriteReferences(doc, replacementFor, changes) {
	// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
	const walk = (node, location) => {
		if (isYamlScalar(node)) {
			if (typeof node.value !== 'string') return;
			const value = node.value.replace(PROJECT_TOKEN, (token, dottedKey) => {
				const replacement = replacementFor(dottedKey, location);
				if (replacement === undefined) return token;
				changes.push(`rewrote ${location}: ${token} -> ${replacement}`);
				return replacement;
			});
			if (value !== node.value) node.value = value;
		} else if (isMap(node)) {
			for (const pair of node.items) walk(pair.value, location === '' ? String(pair.key.value) : `${location}.${pair.key.value}`);
		} else if (isSeq(node)) {
			node.items.forEach((item, index) => {
				walk(item, `${location}[${(isMap(item) ? item.get('id') : undefined) ?? index}]`);
			});
		}
	};
	walk(doc.contents, '');
}

function dottedLabel(label) {
	return label.replace(/\[([^\]]*)\]/g, '.$1');
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
// biome-ignore lint/complexity/noExcessiveLinesPerFunction: pre-existing: removed by the refactor issue
function applyRetiredKeys(doc, changes) {
	let modified = false;
	for (const retired of RETIRED_KEYS) {
		for (const { path: oldPath, holderPath, label } of findRetiredKey(doc, retired.key.split('.'))) {
			const oldKey = dottedLabel(label);
			if (retired.renamedTo === undefined) {
				const before = doc.toJS();
				rewriteReferences(
					doc,
					(dottedKey) => {
						if (dottedKey !== oldKey) return undefined;
						try {
							return resolveProjectKey(before, dottedKey);
						} catch {
							return undefined;
						}
					},
					changes,
				);
				doc.deleteIn(oldPath);
				const decideNote = retired.decide === true ? ` — to decide: ${retired.hint.replace(/^removed: /, '')}` : '';
				changes.push(`removed ${label}${decideNote}`);
				modified = true;
				continue;
			}
			const base = retired.key.includes('[]') ? holderPath : [];
			const newPath = [...base, ...retired.renamedTo.split('.')];
			const newKey = [...oldKey.split('.').slice(0, base.length === 0 ? 0 : -1), retired.renamedTo].join('.');
			if (doc.hasIn(newPath)) {
				const oldNode = doc.getIn(oldPath, true);
				const oldValue = isYamlScalar(oldNode) ? oldNode.value : oldNode?.toJSON?.();
				doc.deleteIn(oldPath);
				changes.push(`removed ${label} (${retired.renamedTo} already set; its value was ${JSON.stringify(oldValue)})`);
				rewriteReferences(
					doc,
					(dottedKey, location) => {
						if (dottedKey !== oldKey) return undefined;
						if (dottedLabel(location) === newKey && typeof oldValue === 'string') return oldValue;
						return `{{project:${newKey}}}`;
					},
					changes,
				);
				modified = true;
				continue;
			}
			doc.setIn(newPath, doc.getIn(oldPath, true));
			doc.deleteIn(oldPath);
			changes.push(`renamed ${label} -> ${retired.renamedTo}`);
			rewriteReferences(doc, (dottedKey) => (dottedKey === oldKey ? `{{project:${newKey}}}` : undefined), changes);
			modified = true;
		}
	}
	const graph = doc.get('graph', true);
	if (isMap(graph)) {
		for (const key of graph.items.map((pair) => String(isYamlScalar(pair.key) ? pair.key.value : pair.key))) {
			const value = graph.get(key);
			if (value !== 'none') continue;
			rewriteReferences(doc, (dottedKey) => (dottedKey === `graph.${key}` ? value : undefined), changes);
			graph.delete(key);
			changes.push(`removed graph.${key} (none)`);
			modified = true;
		}
		if (!graph.has('setup') && !graph.has('install')) {
			for (const pair of graph.items) {
				const key = String(isYamlScalar(pair.key) ? pair.key.value : pair.key);
				const value = graph.get(key);
				rewriteReferences(doc, (dottedKey) => (dottedKey === `graph.${key}` ? value : undefined), changes);
			}
			doc.delete('graph');
			changes.push('removed graph (no setup or install)');
			modified = true;
		}
	}
	const environments = doc.get('environments', true);
	if (isSeq(environments)) {
		environments.items.forEach((environment, index) => {
			const ui = isMap(environment) ? environment.get('ui', true) : undefined;
			if (isMap(ui) && ui.items.length === 0) {
				environment.delete('ui');
				changes.push(`removed environments[${environment.get('id') ?? index}].ui`);
				modified = true;
			}
		});
	}
	return modified;
}

const RETIRED_ROLES = ['implementer', 'test-writer'];
const MERGED_ROLE = 'developer';
const RENAMED_ROLE = { from: 'leader', to: 'orchestrator' };
const ROLE_SECTIONS = [
	{ path: ['role_skills'], batches: false },
	{ path: ['role_batch_skills'], batches: true },
	{ path: ['hooks', 'roles'], batches: false },
];

const mergedList = (first, second) => [...new Set([...first, ...second])];

function mergedRole(current, incoming, batches) {
	if (!batches) return mergedList(current, incoming);
	const merged = { ...current };
	for (const [batch, list] of Object.entries(incoming)) merged[batch] = mergedList(merged[batch] ?? [], list);
	return merged;
}

function migrateRenamedRole(section, label, changes) {
	if (!section.has(RENAMED_ROLE.from)) return false;
	if (section.has(RENAMED_ROLE.to)) {
		const oldValue = section.get(RENAMED_ROLE.from, true)?.toJSON?.();
		section.delete(RENAMED_ROLE.from);
		changes.push(`removed ${label}.${RENAMED_ROLE.from} (${RENAMED_ROLE.to} already set; its value was ${JSON.stringify(oldValue)})`);
	} else {
		section.set(RENAMED_ROLE.to, section.get(RENAMED_ROLE.from));
		section.delete(RENAMED_ROLE.from);
		changes.push(`moved ${label}.${RENAMED_ROLE.from} -> ${label}.${RENAMED_ROLE.to}`);
	}
	return true;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing: removed by the refactor issue
function migrateRoleKeys(doc, changes) {
	let modified = false;
	for (const { path: sectionPath, batches } of ROLE_SECTIONS) {
		const section = doc.getIn(sectionPath);
		if (!isMap(section)) continue;
		const label = sectionPath.join('.');
		modified = migrateRenamedRole(section, label, changes) || modified;
		for (const retired of RETIRED_ROLES) {
			if (!section.has(retired)) continue;
			const incoming = section.get(retired)?.toJSON?.();
			// biome-ignore lint/style/noNestedTernary: pre-existing: removed by the refactor issue
			const current = section.has(MERGED_ROLE) ? section.get(MERGED_ROLE)?.toJSON?.() : batches ? {} : [];
			const wellShaped = (value) =>
				batches
					? value !== null && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(Array.isArray)
					: Array.isArray(value);
			if (!wellShaped(incoming) || !wellShaped(current)) continue;
			section.set(MERGED_ROLE, doc.createNode(mergedRole(current, incoming, batches)));
			section.delete(retired);
			changes.push(`moved ${label}.${retired} -> ${label}.${MERGED_ROLE}`);
			modified = true;
		}
	}
	return modified;
}

function applyRetiredDefaults(doc, defaults, changes) {
	for (const { key, previous } of RETIRED_DEFAULTS) {
		const keyPath = key.split('.');
		const current = doc.getIn(keyPath);
		if (typeof current !== 'string' || !previous.includes(current) || !defaults.hasIn(keyPath)) continue;
		doc.setIn(keyPath, defaults.getIn(keyPath, true));
		changes.push(`updated ${key} (previous default)`);
	}
}

function markReportsToTranslate(doc, changes, from) {
	const language = doc.getIn(['reports', 'language']);
	if (typeof language !== 'string' || language === 'en') return;
	const languageName = doc.getIn(['reports', 'language_name']) ?? language;
	for (let index = from; index < changes.length; index++) {
		if (/^(added reports\.|updated reports\.)/.test(changes[index])) changes[index] += ` — to decide: translate it to ${languageName}`;
	}
}

function addLintConfig(doc, lintConfig, changes) {
	if (lintConfig === undefined || !isMap(doc.get('ci')) || doc.hasIn(['ci', 'lint_config'])) return false;
	doc.setIn(['ci', 'lint_config'], lintConfig.length === 0 ? 'none' : lintConfig);
	changes.push('added ci.lint_config');
	return true;
}

export function migrateBindingText(bindingText, defaultsText, lintConfig) {
	const doc = parseDocument(bindingText);
	if (doc.errors.length > 0) return { text: bindingText, changes: [] };
	const changes = [];
	let modified = applyRetiredKeys(doc, changes);
	modified = migrateRoleKeys(doc, changes) || modified;
	const defaults = parseDocument(defaultsText);
	if (doc.contents === null) doc.contents = new YAMLMap();
	modified = addLintConfig(doc, lintConfig, changes) || modified;
	if (isMap(doc.contents) && isMap(defaults.contents)) {
		const before = changes.length;
		applyRetiredDefaults(doc, defaults, changes);
		addMissingDefaults(doc, defaults.contents, [], changes);
		markReportsToTranslate(doc, changes, before);
		modified ||= changes.length > before;
	}
	if (isMap(doc.contents) && doc.hasIn(['tests', 'verification', 'harness']) && !doc.has('harness')) {
		doc.set('harness', { docs: { path: '.agent-factory/core/', read_in_full: ['README.md'] } });
		changes.push('added harness.docs');
		modified = true;
	}
	return { text: modified ? doc.toString({ lineWidth: 0 }) : bindingText, changes };
}

export function migrateProjectBinding(projectRoot, defaultsFile, lintConfig) {
	const file = path.join(projectRoot, PROJECT_BINDING_FILE);
	const original = fs.readFileSync(file, 'utf8');
	const { text, changes } = migrateBindingText(original, fs.readFileSync(defaultsFile, 'utf8'), lintConfig);
	if (text !== original) fs.writeFileSync(file, text);
	return changes;
}

const RENAMED_SLOTS = [
	['leader.md', 'orchestrator.md'],
	['leader-plan.md', 'orchestrator-plan.md'],
];
const SLOTS_DIR = 'harness/slots';
export const PREVIOUS_DIR = '.agent-factory/previous';

export function setAsidePath(projectRoot, relative) {
	const target = path.join(projectRoot, PREVIOUS_DIR, relative);
	fs.rmSync(target, { recursive: true, force: true });
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.cpSync(path.join(projectRoot, relative), target, { recursive: true });
	fs.rmSync(path.join(projectRoot, relative), { recursive: true, force: true });
	return `${relative} -> ${PREVIOUS_DIR}/${relative}`;
}

export function migrateRenamedSlots(projectRoot) {
	const lines = [];
	for (const [oldName, newName] of RENAMED_SLOTS) {
		const oldRelative = `${SLOTS_DIR}/${oldName}`;
		if (!fs.existsSync(path.join(projectRoot, oldRelative))) continue;
		const newRelative = `${SLOTS_DIR}/${newName}`;
		if (fs.existsSync(path.join(projectRoot, newRelative))) {
			lines.push(setAsidePath(projectRoot, oldRelative));
		} else {
			fs.renameSync(path.join(projectRoot, oldRelative), path.join(projectRoot, newRelative));
			lines.push(`${oldRelative} -> ${newRelative}`);
		}
	}
	return lines;
}

export function dropDeclaredHooks(projectRoot, names) {
	const file = path.join(projectRoot, PROJECT_BINDING_FILE);
	if (!fs.existsSync(file)) return [];
	const doc = parseDocument(fs.readFileSync(file, 'utf8'));
	if (doc.errors.length > 0) return [];
	const roles = doc.getIn(['hooks', 'roles']);
	const lists = [
		['hooks', 'global'],
		['hooks', 'session_start'],
		['hooks', 'stop'],
		...(isMap(roles) ? roles.items.map((pair) => ['hooks', 'roles', String(pair.key)]) : []),
	];
	const dropped = new Set();
	for (const list of lists) {
		const items = doc.getIn(list);
		if (!isSeq(items)) continue;
		const kept = items.items.filter((item) => {
			const name = String(isYamlScalar(item) ? item.value : item)
				.trim()
				.split(/\s+/)[0];
			if (!names.includes(name)) return true;
			dropped.add(name);
			return false;
		});
		if (kept.length !== items.items.length) items.items = kept;
	}
	if (dropped.size > 0) fs.writeFileSync(file, String(doc));
	return [...dropped];
}

const repositoryBindingCache = new Map();

export function loadRepositoryBinding() {
	const root = repositoryRoot(process.cwd());
	if (!repositoryBindingCache.has(root)) repositoryBindingCache.set(root, loadProjectBinding(root));
	return repositoryBindingCache.get(root);
}

export function environmentsByTasksRank(binding) {
	return [...binding.environments].sort((first, second) => first.tasks_rank - second.tasks_rank);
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

class MissingProjectKeyError extends Error {
	constructor(key) {
		super(`unknown project key "${key}"`);
		this.key = key;
	}
}

export function resolveProjectKey(binding, dottedKey) {
	let value = binding;
	for (const segment of dottedKey.split('.')) {
		const step = childOf(value, segment);
		if (!step.found) throw new MissingProjectKeyError(dottedKey);
		value = step.child;
	}
	if (isScalar(value)) return String(value);
	if (Array.isArray(value) && value.every(isScalar)) return value.map(String).join(LIST_SEPARATOR);
	throw new Error(`project key "${dottedKey}" is not a scalar or a list of scalars`);
}

export function renderProjectTokens(text, binding, file) {
	return text.replace(PROJECT_TOKEN, (token, dottedKey) => {
		let resolved;
		try {
			resolved = resolveProjectKey(binding, dottedKey);
		} catch (error) {
			throw new Error(`${file}: cannot resolve ${token}: ${error.message}`);
		}
		if (resolved === 'none') throw new Error(`${file}: {{project:${dottedKey}}} is none here: guard the line with {{project-if:${dottedKey}}}`);
		return resolved;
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

function schemaAllowsPath(schema, segments) {
	return segments.every((segment) => {
		if (schema.fields !== undefined) {
			if (!Object.hasOwn(schema.fields, segment)) return false;
			schema = schema.fields[segment];
			return true;
		}
		if (schema.of !== undefined) {
			schema = schema.of;
			return true;
		}
		return schema.type === 'object';
	});
}

function isNonEmpty(value) {
	if (typeof value === 'string' || Array.isArray(value)) return value.length > 0;
	if (isPlainObject(value)) return Object.keys(value).length > 0;
	return true;
}

function projectKeyIsFilled(binding, dottedKey, file, tokenName) {
	let value = binding;
	for (const segment of dottedKey.split('.')) {
		const step = childOf(value, segment);
		if (!step.found) {
			if (!schemaAllowsPath(BINDING_SCHEMA, dottedKey.split('.'))) {
				const hint = retiredKeyHint(dottedKey);
				throw new Error(`${file}: unknown project key {{${tokenName}:${dottedKey}}}${hint === undefined ? '' : ` (${hint})`}`);
			}
			return false;
		}
		value = step.child;
	}
	return value !== 'none' && isNonEmpty(value);
}

export function renderProjectBlocks(text, binding, blockRenderers, file) {
	return text
		.split('\n')
		.flatMap((line) => {
			const conditional = line.match(PROJECT_IF_LINE);
			if (conditional !== null) {
				const [, indent, dottedKey, rest] = conditional;
				return projectKeyIsFilled(binding, dottedKey, file, 'project-if') ? [`${indent}${rest}`] : [];
			}
			const negated = line.match(PROJECT_UNLESS_LINE);
			if (negated !== null) {
				const [, indent, dottedKey, rest] = negated;
				return projectKeyIsFilled(binding, dottedKey, file, 'project-unless') ? [] : [`${indent}${rest}`];
			}
			const match = line.trim().match(PROJECT_BLOCK_LINE);
			if (match === null) return [line];
			const name = match[1];
			if (!Object.hasOwn(blockRenderers, name)) throw new Error(`${file}: unknown project block {{project-block:${name}}}`);
			return [indentBlock(blockRenderers[name](binding), leadingWhitespace(line))];
		})
		.join('\n');
}

function missingKeyOf(read, token, file) {
	try {
		read();
		return [];
	} catch (error) {
		if (error instanceof MissingProjectKeyError) return [error.key];
		throw new Error(`${file}: cannot resolve ${token}: ${error.message}`);
	}
}

export function findMissingProjectKeys(text, binding, file, blockRenderers = {}) {
	const lines = text.split('\n').flatMap((line) => {
		const conditional = line.match(PROJECT_IF_LINE);
		if (conditional !== null) return projectKeyIsFilled(binding, conditional[2], file, 'project-if') ? [conditional[3]] : [];
		const negated = line.match(PROJECT_UNLESS_LINE);
		if (negated !== null) return projectKeyIsFilled(binding, negated[2], file, 'project-unless') ? [] : [negated[3]];
		return [line];
	});
	const tokenKeys = lines.flatMap((line) => [...line.matchAll(PROJECT_TOKEN)].map((match) => match[1]));
	const blockKeys = lines.flatMap((line) => {
		const name = line.trim().match(PROJECT_BLOCK_LINE)?.[1];
		return name !== undefined && Object.hasOwn(blockRenderers, name)
			? missingKeyOf(() => blockRenderers[name](binding), `{{project-block:${name}}}`, file)
			: [];
	});
	const keys = [...tokenKeys.flatMap((key) => missingKeyOf(() => resolveProjectKey(binding, key), `{{project:${key}}}`, file)), ...blockKeys];
	return [...new Set(keys)].map((key) => ({ file, key }));
}

export function findUnresolvedTokens(text) {
	return text.match(ANY_TOKEN) ?? [];
}

export function assertTokensResolved(text, file) {
	const tokens = findUnresolvedTokens(text);
	if (tokens.length > 0) throw new Error(`${file}: unresolved token(s) ${[...new Set(tokens)].join(', ')}`);
}

function readProjectSlot(slotsDir, name) {
	const file = path.join(slotsDir, `${name}.md`);
	return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\s+$/, '') : '';
}

export function renderProjectSlots(text, slotsDir, renderSlot = (slot) => slot) {
	const read = (name) => {
		const slot = readProjectSlot(slotsDir, name);
		return slot === '' ? slot : renderSlot(slot, name);
	};
	return text
		.split('\n')
		.flatMap((line) => {
			const own = line.match(PROJECT_SLOT_LINE);
			if (own !== null) {
				const slot = read(own[1]);
				return slot === '' ? [] : [slot];
			}
			return [line.replace(PROJECT_SLOT_TOKEN, (_token, name) => read(name))];
		})
		.join('\n');
}
