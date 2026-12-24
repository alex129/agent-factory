import { BOOLEAN, listOf, NUMBER, OBJECT, optional, RULE_APP_RANK, STRING, STRINGS, shape, strictShape } from './schema-types.ts';

export const ENVIRONMENT_SCHEMA = strictShape({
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

export const TESTS_SCHEMA = strictShape({
	unit: shape({ files: STRINGS, run_file: STRING }),
	support: STRINGS,
	ui_evidence_dir: STRING,
	services_check: optional(STRING),
	kinds: listOf(TEST_KIND_SCHEMA, 'id'),
	verification: VERIFICATION_SCHEMA,
});
