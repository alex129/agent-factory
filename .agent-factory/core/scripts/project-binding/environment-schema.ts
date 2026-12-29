import { BOOLEAN, listOf, NUMBER, optional, RULE_APP_RANK, type Schema, STRING, STRINGS, shape, strictShape } from './schema-types.ts';
import { UNIT_TEST_ID } from './test-declarations.ts';

const UNIT_FIELDS = { id: STRING, files: STRINGS, run: optional(STRING), run_file: STRING, unit_projects: optional(STRINGS), dir: optional(STRING) };

const KIND_FIELDS = {
	id: STRING,
	files: STRINGS,
	skill: STRING,
	run_file: STRING,
	dir: optional(STRING),
	before: optional(STRINGS),
	checks: optional(STRINGS),
	ready: optional(STRING),
	captures: BOOLEAN,
	in_session: BOOLEAN,
};

const TEST_ENTRY_SCHEMA: Schema = {
	...strictShape({ ...UNIT_FIELDS, ...KIND_FIELDS }),
	variant: (entry) => (entry.id === UNIT_TEST_ID ? UNIT_FIELDS : KIND_FIELDS),
};

export const ENVIRONMENT_SCHEMA = strictShape({
	id: STRING,
	label: STRING,
	tasks_rank: NUMBER,
	explore_signal: STRING,
	paths: STRINGS,
	docs: shape({ path: STRING, read_in_full: STRINGS, conventions: STRING }),
	skills: listOf(shape({ topic: STRING, names: STRINGS })),
	checks: optional(STRINGS),
	batch: shape({ green_batches: STRING, strategy: STRING, parallel: STRING }),
	rules_app: RULE_APP_RANK,
	security_review: BOOLEAN,
	domain_design_paths: STRINGS,
	domain_design_skills: STRINGS,
	ui: optional(shape({ source: STRING, captures: optional(BOOLEAN) })),
	tests: { ...listOf(TEST_ENTRY_SCHEMA, 'id'), uniqueIds: true },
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

export const TESTS_SCHEMA = strictShape({
	support: STRINGS,
	ui_evidence_dir: STRING,
	services_check: optional(STRING),
	verification: VERIFICATION_SCHEMA,
});
