export type RetiredKey = { key: string; hint?: string; renamedTo?: string; decide?: boolean };

export const RETIRED_KEYS: RetiredKey[] = [
	{ key: 'environments[].scoped_checks', renamedTo: 'checks' },
	{ key: 'environments[].ui.evidence', hint: 'removed: declare UI-evidence runs in `environments[].tests` with `captures: true`', decide: true },
	{ key: 'tests.red', hint: "removed: declare the project's test runs in `environments[].tests`", decide: true },
	{ key: 'tests.close', hint: "removed: declare the project's test runs in `environments[].tests`", decide: true },
	{ key: 'tests.verification.backend_unit', hint: "removed: declare the run in the environment's `tests` or `checks`", decide: true },
	{ key: 'tests.verification.web_unit', hint: "removed: declare the run in the environment's `tests` or `checks`", decide: true },
	{ key: 'tests.verification.shared', hint: "removed: declare the run in the environment's `tests` or `checks`", decide: true },
	{ key: 'tests.verification.web_typecheck_lint', hint: "removed: declare the run in the environment's `tests` or `checks`", decide: true },
	{ key: 'tests.verification.unit_file_run', renamedTo: 'tests.unit.run_file' },
	{ key: 'tests.verification.stub_search_roots', hint: 'removed: delete it' },
	{ key: 'tests.verification.root_typecheck', hint: 'removed: delete it' },
	{ key: 'tests.verification.package_filter_aliases', hint: 'removed: delete it' },
	{ key: 'tests.verification.unit_project_alias', hint: 'removed: delete it' },
	{ key: 'graph.unpack', renamedTo: 'graph.setup' },
	{ key: 'graph.branch', hint: 'removed: `graph.setup` says how to obtain the graph' },
	{ key: 'graph.local', hint: 'removed: `graph.setup` says how to obtain the graph' },
	{ key: 'ci.watch_runner', hint: 'removed: the core runs its own watcher' },
	{
		key: 'ci.names.publish_ui_evidence',
		hint: "removed: the delivery publishes the UI captures itself, so delete your project's own publish job and cleanup workflow; `ci.ui_evidence.branch: none` keeps publication off",
		decide: true,
	},
	{ key: 'ci.ui_evidence.burn_in_artifact', hint: 'removed: delete it, the delivery publishes the UI captures itself', decide: true },
];

export const RETIRED_DEFAULTS = [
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

const CONVERTED_KEY_HINTS = {
	'environments[].test_command': 'removed: declare `environments[].tests` `{id: unit, run: …}`',
	test_commands: "removed: an environment's gate is its `checks` and then the `run` of the `unit` entry of `environments[].tests`",
	'tests.unit': 'removed: declare a `unit` entry in `environments[].tests`',
	'tests.kinds': 'removed: declare each kind in `environments[].tests`',
	'tests.kinds[].run': 'named `run_file` in `environments[].tests`',
	'tests.kinds[].environment': 'removed: the kind is declared under its environment in `environments[].tests`',
	'environments[].tests.unit_projects': 'removed: it is `unit_projects` of the `unit` entry of `environments[].tests`',
	'environments[].tests[].run': 'named `run_file`: `run` is the whole suite, of `unit` only',
	'tests.verification.unit_file_run': 'renamed to `run_file` of the `unit` entry of `environments[].tests`',
};

const UNKNOWN_KEY_HINTS: Record<string, string | undefined> = {
	...Object.fromEntries(
		RETIRED_KEYS.map((retired) => [retired.key, retired.renamedTo === undefined ? retired.hint : `renamed to \`${retired.renamedTo}\``]),
	),
	...CONVERTED_KEY_HINTS,
};

function withListForm(key: string) {
	return key.replace(/^environments\.[^.[\]]+\./, 'environments[].').replace(/^tests\.kinds\.[^.]+\./, 'tests.kinds[].');
}

export function retiredKeyHint(key: string) {
	const segments = withListForm(key).split('.');
	while (segments.length > 0) {
		const hint = UNKNOWN_KEY_HINTS[segments.join('.')];
		if (hint !== undefined) return hint;
		segments.pop();
	}
	return undefined;
}
