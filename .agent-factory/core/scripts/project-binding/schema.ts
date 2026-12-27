import { ENVIRONMENT_SCHEMA, TESTS_SCHEMA } from './environment-schema.ts';
import { childPath } from './key-paths.ts';
import { listOf, optional, type Schema, STRING, STRINGS, shape, strictShape } from './schema-types.ts';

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

export const BINDING_SCHEMA = shape({
	hooks: HOOKS_BINDING_SCHEMA,
	harness: optional(shape({ docs: shape({ path: STRING, read_in_full: STRINGS }) })),
	product: shape({ name: STRING, description: STRING, agents_title: STRING, per_developer_connectors: STRINGS }),
	toolchain: shape({ package_manager: STRING, unit_test_runner: STRING }),
	environments: listOf(ENVIRONMENT_SCHEMA, 'id'),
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
	lsp: optional(strictShape({ languages: { type: 'list', of: { type: 'string', nonEmpty: true }, nonEmpty: true } })),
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

function collectOptionalKeys(schema: Schema, keyPath: string, keys: string[]) {
	for (const [key, fieldSchema] of Object.entries(schema.fields ?? {})) {
		const fieldPath = childPath(keyPath, key);
		if (fieldSchema.optional === true) keys.push(fieldPath);
		collectOptionalKeys(fieldSchema, fieldPath, keys);
	}
	if (schema.type === 'list' && schema.of !== undefined) collectOptionalKeys(schema.of, `${keyPath}[]`, keys);
}

export function optionalBindingKeys() {
	const keys: string[] = [];
	collectOptionalKeys(BINDING_SCHEMA, '', keys);
	return keys;
}
