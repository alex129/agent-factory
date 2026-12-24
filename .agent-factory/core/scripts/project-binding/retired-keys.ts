export type RetiredKey = { key: string; hint?: string; renamedTo?: string; decide?: boolean };

export const RETIRED_KEYS: RetiredKey[] = [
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

const UNKNOWN_KEY_HINTS: Record<string, string | undefined> = Object.fromEntries(
	RETIRED_KEYS.map((retired) => [retired.key, retired.renamedTo === undefined ? retired.hint : `renamed to \`${retired.renamedTo}\``]),
);

export function retiredKeyHint(key: string) {
	return UNKNOWN_KEY_HINTS[key];
}
