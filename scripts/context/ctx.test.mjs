import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = join(HERE, 'ctx.mjs');
const PACKAGE_PROJECT_YAML = join(HERE, '..', '..', 'harness', 'project.yaml');

function sampleEnvironment(id, label, rank, paths) {
	return {
		id,
		label,
		tasks_rank: rank,
		explore_signal: `${label} changes`,
		paths,
		docs: { path: `${paths[0]}docs/`, read_in_full: ['architecture.md', 'conventions.md'], conventions: 'conventions.md' },
		skills: [],
		test_command: `pnpm --filter ${id} test`,
		scoped_checks: [],
		batch: { green_batches: '1', strategy: 'Contract → red → green → close', parallel: 'No' },
		rules_app: false,
		security_review: false,
		domain_design_paths: [],
		domain_design_skills: [],
		ui: { evidence: false },
		tests: { unit_projects: [] },
		verification: { unit: `{{project:environments.${id}.test_command}}` },
	};
}

const ENVIRONMENT_NAMED_VERIFICATION_KEYS = [
	'backend_unit',
	'backend_integration',
	'web_typecheck_lint',
	'web_unit',
	'web_e2e',
	'web_e2e_full_suite_minutes',
	'e2e_backend_port',
	'e2e_web_port',
	'mobile',
	'shared',
	'burn_in_backend',
	'burn_in_web',
	'burn_in_mobile',
];

function sampleProjectYaml() {
	const binding = parseYaml(readFileSync(PACKAGE_PROJECT_YAML, 'utf8'));
	binding.schema_version = '1.0';
	binding.environments = [
		sampleEnvironment('shared', 'Shared', 0, ['packages/shared/']),
		sampleEnvironment('backend', 'Backend', 1, ['apps/backend/']),
		sampleEnvironment('web', 'Web', 2, ['apps/web/']),
		sampleEnvironment('mobile', 'Mobile', 2, ['apps/mobile/']),
	];
	binding.test_commands = [{ label: 'Backend unit', command: '{{project:environments.backend.test_command}}' }];
	for (const key of ENVIRONMENT_NAMED_VERIFICATION_KEYS) delete binding.tests.verification[key];
	binding.code = { ...binding.code, roots: binding.code?.roots ?? binding.code_roots };
	delete binding.code_roots;
	return stringifyYaml(binding, { lineWidth: 0 });
}

const COMPONENT = 'apps/web/src/components/StatusBadge/StatusBadge.tsx';
const COMPONENT_TEST = 'apps/web/src/components/StatusBadge/StatusBadge.test.tsx';
const COMPONENT_NODE_ID = 'apps_web_src_components_statusbadge_statusbadge';
const JOB_ROW = 'apps/web/src/features/jobs/JobRow.tsx';
const JOB_CARD = 'apps/web/src/features/jobs/JobCard.tsx';
const FORMAT_HELPER = 'apps/web/src/lib/format.ts';
const WEB_CONVENTIONS = 'apps/web/docs/conventions.md';
const GRAPH_FALLBACK_LINE = 'graph unavailable — git grep fallback';

const webConventionsText = [
	'# Web conventions',
	'',
	'## Components',
	'',
	'- Components live in their own folder with a same-folder test.',
	'- Card rows align with `items-center` and `gap-2` utility classes.',
	'',
	'## Hooks',
	'',
	'- Queries stay inside hooks.',
	'',
	'## Testing',
	'',
	'- Tests render through renderWithIntl.',
	'',
].join('\n');

const componentText = [
	"import { clsx } from 'clsx';",
	'',
	'export function StatusBadge({ status }) {',
	"\treturn <span className={clsx('badge', status)}>{status}</span>;",
	'}',
	'',
].join('\n');

const consumerText = (name) =>
	[
		"import { StatusBadge } from '@/components/StatusBadge/StatusBadge';",
		'',
		`export function ${name}({ job }) {`,
		'\treturn <StatusBadge status={job.status} />;',
		'}',
		'',
	].join('\n');

const siblingText = (name) =>
	[`export function ${name}({ children }) {`, '\treturn (', '\t\t<div className="flex items-center gap-2">{children}</div>', '\t);', '}', ''].join(
		'\n',
	);

const fixtureFiles = {
	'docs/harness/README.md': '# Harness\n\n## Gotchas\n\n- Restart the session after a hook change.\n',
	[WEB_CONVENTIONS]: webConventionsText,
	[COMPONENT]: componentText,
	[COMPONENT_TEST]: "import { StatusBadge } from './StatusBadge';\n\ntest('renders', () => StatusBadge);\n",
	[JOB_ROW]: consumerText('JobRow'),
	[JOB_CARD]: consumerText('JobCard'),
	[FORMAT_HELPER]: 'export const formatDate = (value) => value;\n',
	'apps/web/src/lib/format.test.ts': "import { formatDate } from './format';\n\ntest('formats', () => formatDate);\n",
	'apps/web/src/components/Card/Card.tsx': siblingText('Card'),
	'apps/web/src/components/Row/Row.tsx': siblingText('Row'),
};

const gitEnv = {
	...process.env,
	GIT_AUTHOR_NAME: 'Ctx Test',
	GIT_AUTHOR_EMAIL: 'ctx@test.invalid',
	GIT_COMMITTER_NAME: 'Ctx Test',
	GIT_COMMITTER_EMAIL: 'ctx@test.invalid',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_CONFIG_GLOBAL: devNull,
};

function git(cwd, args) {
	return execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: gitEnv });
}

function writeRepoFile(repo, path, text) {
	mkdirSync(dirname(join(repo, path)), { recursive: true });
	writeFileSync(join(repo, path), text);
}

function writeExecutable(path, body) {
	writeFileSync(path, `#!${process.execPath}\n${body}\n`);
	chmodSync(path, 0o755);
}

function graphStubBody() {
	const edges = [
		`  --> clsx [imports] [EXTRACTED] ${COMPONENT}:L1`,
		`  <-- JobRow [imports] [EXTRACTED] ${JOB_ROW}:L1`,
		`  <-- JobCard [imports] [EXTRACTED] ${JOB_CARD}:L1`,
		`  <-- JobCard [calls] [EXTRACTED] ${JOB_CARD}:L4`,
	];
	return [
		'const [command, nodeId] = process.argv.slice(2);',
		`if (command !== 'explain' || nodeId !== '${COMPONENT_NODE_ID}') process.exit(1);`,
		`process.stdout.write(${JSON.stringify(`Node: ${COMPONENT_NODE_ID}\n${edges.join('\n')}\n`)});`,
	].join('\n');
}

function withFixtureRepo(use) {
	const root = mkdtempSync(join(tmpdir(), 'ctx-'));
	try {
		const repo = join(root, 'repo');
		const bin = join(root, 'bin');
		mkdirSync(repo);
		mkdirSync(bin);
		git(repo, ['init', '-q', '-b', 'main']);
		mkdirSync(join(repo, 'harness'));
		writeFileSync(join(repo, 'harness', 'project.yaml'), sampleProjectYaml());
		for (const [path, text] of Object.entries(fixtureFiles)) writeRepoFile(repo, path, text);
		git(repo, ['add', '-A']);
		git(repo, ['commit', '-q', '-m', 'base']);
		const graph = join(bin, 'graphify');
		writeExecutable(graph, graphStubBody());
		const brokenGraph = join(bin, 'graphify-broken');
		writeExecutable(brokenGraph, 'process.exit(1);');
		return use({ repo, graph, brokenGraph, missingGraph: join(bin, 'no-such-graphify') });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function runCtx(repo, args, graphBinary) {
	const result = spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
		cwd: repo,
		encoding: 'utf8',
		env: { ...gitEnv, FLUXPUT_GRAPHIFY_BIN: graphBinary },
	});
	return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function sectionsOf(stdout) {
	const sections = [];
	for (const line of stdout.split('\n')) {
		if (line.startsWith('## ')) sections.push({ heading: line, lines: [] });
		else if (sections.length > 0 && line !== '') sections.at(-1).lines.push(line);
	}
	return sections;
}

function sectionOf(stdout, heading) {
	return sectionsOf(stdout).find((section) => section.heading === heading);
}

function headingsOf(stdout) {
	return sectionsOf(stdout).map((section) => section.heading);
}

function conventionLine(lineNumber) {
	return `${WEB_CONVENTIONS}:${lineNumber}: ${webConventionsText.split('\n')[lineNumber - 1]}`;
}

function branchWith(repo, path, text) {
	git(repo, ['checkout', '-q', '-b', 'feature']);
	writeRepoFile(repo, path, text);
	git(repo, ['add', '-A']);
	git(repo, ['commit', '-q', '-m', 'feature']);
}

describe('ctx component context', () => {
	test('should print the file, its tests, its consumers and the matching conventions section in one call when given --file --tests --consumers --conventions web', () => {
		const result = withFixtureRepo(({ repo, graph }) => runCtx(repo, ['--file', COMPONENT, '--tests', '--consumers', '--conventions', 'web'], graph));

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(
			headingsOf(result.stdout),
			[`## file ${COMPONENT}`, '## tests', '## consumers', '## conventions web › Components'],
			result.stdout,
		);
		assert.deepEqual(
			sectionOf(result.stdout, `## file ${COMPONENT}`)?.lines.filter((line) => !/^\d+:\s*$/.test(line)),
			componentText
				.split('\n')
				.map((text, index) => ({ text, number: index + 1 }))
				.filter(({ text }) => text !== '')
				.map(({ text, number }) => `${number}: ${text}`),
			result.stdout,
		);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [COMPONENT_TEST], result.stdout);
		assert.deepEqual(sectionOf(result.stdout, '## consumers')?.lines, [JOB_CARD, JOB_ROW], result.stdout);
		const conventions = sectionOf(result.stdout, '## conventions web › Components')?.lines ?? [];
		assert.ok(conventions.includes(conventionLine(5)), result.stdout);
		assert.ok(conventions.includes(conventionLine(6)), result.stdout);
		assert.equal(
			conventions.some((line) => line.startsWith(`${WEB_CONVENTIONS}:10:`) || line.startsWith(`${WEB_CONVENTIONS}:14:`)),
			false,
			result.stdout,
		);
	});

	test('should print only lines a to b of the file when --lines a-b is given', () => {
		const result = withFixtureRepo(({ repo, graph }) => runCtx(repo, ['--file', COMPONENT, '--lines', '3-4'], graph));

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(
			sectionOf(result.stdout, `## file ${COMPONENT}`)?.lines,
			['3: export function StatusBadge({ status }) {', "4: \treturn <span className={clsx('badge', status)}>{status}</span>;"],
			result.stdout,
		);
	});

	test('should print the Testing section among the conventions when the file is a test file', () => {
		const result = withFixtureRepo(({ repo, graph }) => runCtx(repo, ['--file', COMPONENT_TEST, '--conventions', 'web'], graph));

		assert.equal(result.status, 0, result.stderr);
		assert.ok(sectionOf(result.stdout, '## conventions web › Testing')?.lines.includes(conventionLine(14)), result.stdout);
		assert.equal(headingsOf(result.stdout).includes('## conventions web › Hooks'), false, result.stdout);
	});

	test('should print one no-section line when no conventions heading matches the file', () => {
		const result = withFixtureRepo(({ repo, graph }) => runCtx(repo, ['--file', FORMAT_HELPER, '--conventions', 'web'], graph));

		assert.equal(result.status, 0, result.stderr);
		assert.ok(result.stdout.split('\n').includes(`${WEB_CONVENTIONS}: no section matches ${FORMAT_HELPER}`), result.stdout);
		assert.equal(
			headingsOf(result.stdout).some((heading) => heading.startsWith('## conventions web › ')),
			false,
			result.stdout,
		);
	});

	test('should print the graph-unavailable line and the importing files from git grep when the graph binary is missing or fails', () => {
		for (const pick of [({ missingGraph }) => missingGraph, ({ brokenGraph }) => brokenGraph]) {
			const result = withFixtureRepo((fixture) => runCtx(fixture.repo, ['--file', COMPONENT, '--consumers'], pick(fixture)));

			assert.equal(result.status, 0, result.stderr);
			const consumers = sectionOf(result.stdout, '## consumers')?.lines ?? [];
			assert.equal(consumers[0], GRAPH_FALLBACK_LINE, result.stdout);
			assert.ok(consumers.includes(JOB_ROW) && consumers.includes(JOB_CARD), result.stdout);
		}
	});
});

describe('ctx lens context', () => {
	const badge = 'apps/web/src/components/Badge/Badge.tsx';
	const badgeText = ['export function Badge({ label }) {', '\treturn <span className="flex items-center gap-2">{label}</span>;', '}', ''].join('\n');

	test('should list the diff, the sibling files sharing the added class string and the applying rule line when given --diff --siblings --rules', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			branchWith(repo, badge, badgeText);
			writeFileSync(join(repo, 'notes.txt'), 'draft\n');
			return runCtx(repo, ['--diff', 'main', '--siblings', '--rules'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(headingsOf(result.stdout), ['## diff main', '## siblings', '## rules'], result.stdout);
		assert.deepEqual(sectionOf(result.stdout, '## diff main')?.lines, [`A\t${badge}`, '?\tnotes.txt'], result.stdout);
		const [literal, ...paths] = sectionOf(result.stdout, '## siblings')?.lines ?? [];
		assert.equal(literal, '"flex items-center gap-2"', result.stdout);
		assert.deepEqual([...paths].sort(), ['  apps/web/src/components/Card/Card.tsx:3', '  apps/web/src/components/Row/Row.tsx:3'], result.stdout);
		assert.deepEqual(sectionOf(result.stdout, '## rules')?.lines, [conventionLine(6)], result.stdout);
	});

	test('should print none under siblings and rules when the added lines carry no shared string and no rule token', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			branchWith(repo, 'apps/web/src/lib/limit.ts', 'export const limit = 3;\n');
			return runCtx(repo, ['--diff', 'main', '--siblings', '--rules'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## siblings')?.lines, ['none'], result.stdout);
		assert.deepEqual(sectionOf(result.stdout, '## rules')?.lines, ['none'], result.stdout);
	});
});

describe('ctx usage errors', () => {
	test('should exit 2 with a ctx: message on stderr and print nothing on each usage error', () => {
		const cases = [
			[],
			['--tests'],
			['--consumers'],
			['--conventions', 'web'],
			['--siblings'],
			['--rules'],
			['--diff', 'main', '--tests'],
			['--file', COMPONENT, '--siblings'],
			['--file', COMPONENT, '--bogus'],
			['--file', COMPONENT, '--conventions', 'nope'],
			['--file', 'apps/web/src/components/Missing.tsx'],
		];

		const results = withFixtureRepo(({ repo, graph }) => cases.map((args) => ({ args, ...runCtx(repo, args, graph) })));

		for (const { args, status, stdout, stderr } of results) {
			assert.equal(status, 2, `ctx ${args.join(' ')} exits ${status}: ${stderr}`);
			assert.ok(stderr.startsWith('ctx: '), `ctx ${args.join(' ')} stderr: ${stderr}`);
			assert.equal(stdout, '', `ctx ${args.join(' ')} stdout: ${stdout}`);
		}
	});
});

describe('ctx usage record', () => {
	test('should append one ctx record with the option names in order to tokens.md when it exists', () => {
		const sessionLine = '{"event":"session","session":"s1"}';
		const { result, lines } = withFixtureRepo(({ repo, graph }) => {
			const tokensFile = join(repo, 'openspec', 'progress', 'tokens.md');
			writeRepoFile(repo, 'openspec/progress/tokens.md', `${sessionLine}\n`);
			const run = runCtx(repo, ['--file', COMPONENT, '--lines', '1-2', '--tests'], graph);
			return { result: run, lines: readFileSync(tokensFile, 'utf8').split('\n').filter(Boolean) };
		});

		assert.equal(result.status, 0, result.stderr);
		assert.equal(lines.length, 2, lines.join('\n'));
		assert.equal(lines[0], sessionLine);
		const record = JSON.parse(lines[1]);
		assert.deepEqual(Object.keys(record).sort(), ['at', 'event', 'options']);
		assert.equal(record.event, 'ctx');
		assert.deepEqual(record.options, ['--file', '--lines', '--tests']);
		assert.match(record.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
		assert.ok(Number.isFinite(Date.parse(record.at)), record.at);
	});

	test('should write no tokens.md and still exit 0 when it does not exist', () => {
		const { result, written } = withFixtureRepo(({ repo, graph }) => {
			const run = runCtx(repo, ['--file', COMPONENT, '--tests'], graph);
			return { result: run, written: existsSync(join(repo, 'openspec', 'progress', 'tokens.md')) };
		});

		assert.equal(result.status, 0, result.stderr);
		assert.equal(written, false);
	});

	test('should record the option names in argument order without their values in diff mode', () => {
		const lines = withFixtureRepo(({ repo, graph }) => {
			writeRepoFile(repo, 'openspec/progress/tokens.md', '');
			branchWith(repo, 'apps/web/src/lib/limit.ts', 'export const limit = 3;\n');
			const run = runCtx(repo, ['--rules', '--diff', 'main', '--siblings'], graph);
			assert.equal(run.status, 0, run.stderr);
			return readFileSync(join(repo, 'openspec', 'progress', 'tokens.md'), 'utf8')
				.split('\n')
				.filter(Boolean);
		});

		assert.equal(lines.length, 1, lines.join('\n'));
		assert.deepEqual(JSON.parse(lines[0]).options, ['--rules', '--diff', '--siblings']);
	});

	test('should append no record when the command ends on a usage error', () => {
		const text = withFixtureRepo(({ repo, graph }) => {
			writeRepoFile(repo, 'openspec/progress/tokens.md', '{"event":"session","session":"s1"}\n');
			const run = runCtx(repo, ['--file', COMPONENT, '--bogus'], graph);
			assert.equal(run.status, 2, run.stderr);
			return readFileSync(join(repo, 'openspec', 'progress', 'tokens.md'), 'utf8');
		});

		assert.equal(text, '{"event":"session","session":"s1"}\n');
	});
});

function commitFiles(repo, files) {
	for (const [path, text] of Object.entries(files)) writeRepoFile(repo, path, text);
	git(repo, ['add', '-A']);
	git(repo, ['commit', '-q', '-m', 'more']);
}

describe('ctx more usage errors', () => {
	test('should exit 2 with a ctx: message and the usage line, print nothing, on a repeated option, a missing value, a malformed range, mixed modes or an unknown base', () => {
		const cases = [
			['--file', COMPONENT, '--file', COMPONENT],
			['--file', COMPONENT, '--tests', '--tests'],
			['--file'],
			['--file', '--tests'],
			['--file', COMPONENT, '--lines'],
			['--file', COMPONENT, '--conventions'],
			['--file', COMPONENT, '--lines', '3'],
			['--file', COMPONENT, '--lines', '4-2'],
			['--file', COMPONENT, '--lines', '0-2'],
			['--file', COMPONENT, '--lines', 'a-b'],
			['--file', COMPONENT, '--diff', 'main'],
			['--diff'],
			['--diff', 'main', '--lines', '1-2'],
			['--diff', 'main', '--consumers'],
			['--diff', 'main', '--conventions', 'web'],
			['--diff', 'no-such-ref', '--siblings'],
			['--file', '../outside.tsx'],
			['--file', 'apps/web/src/components'],
		];

		const results = withFixtureRepo(({ repo, graph }) => cases.map((args) => ({ args, ...runCtx(repo, args, graph) })));

		for (const { args, status, stdout, stderr } of results) {
			assert.equal(status, 2, `ctx ${args.join(' ')} exits ${status}: ${stderr}`);
			assert.ok(stderr.startsWith('ctx: '), `ctx ${args.join(' ')} stderr: ${stderr}`);
			assert.ok(stderr.includes('usage: node scripts/harness/context/ctx.mjs'), `ctx ${args.join(' ')} stderr lacks the usage line: ${stderr}`);
			assert.equal(stdout, '', `ctx ${args.join(' ')} stdout: ${stdout}`);
		}
	});

	test('should accept a one-line range at the boundary a equal to b', () => {
		const result = withFixtureRepo(({ repo, graph }) => runCtx(repo, ['--file', COMPONENT, '--lines', '3-3'], graph));

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, `## file ${COMPONENT}`)?.lines, ['3: export function StatusBadge({ status }) {'], result.stdout);
	});
});

describe('ctx tests section', () => {
	test('should list the same-folder test and a test elsewhere that imports the file, and leave out a test of another stem', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, {
				'apps/web/src/features/jobs/JobRow.test.tsx':
					"import { StatusBadge } from '@/components/StatusBadge/StatusBadge';\n\ntest('row', () => StatusBadge);\n",
				'apps/web/src/components/StatusBadgeList/StatusBadgeList.test.tsx': "import { StatusBadgeList } from './StatusBadgeList';\n",
			});
			return runCtx(repo, ['--file', COMPONENT, '--tests'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [COMPONENT_TEST, 'apps/web/src/features/jobs/JobRow.test.tsx'], result.stdout);
	});

	test('should leave the file itself out of its tests and print none when it has no other test', () => {
		const result = withFixtureRepo(({ repo, graph }) => runCtx(repo, ['--file', COMPONENT_TEST, '--tests'], graph));

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, ['none'], result.stdout);
	});
});

describe('ctx rules cap', () => {
	test('should print at most 60 rule lines followed by a count of the rest', () => {
		const bullets = Array.from({ length: 62 }, (_, index) => `- Rule ${index + 1} spaces rows with \`gap-2\`.`);
		const result = withFixtureRepo(({ repo, graph }) => {
			git(repo, ['checkout', '-q', '-b', 'feature']);
			commitFiles(repo, {
				[WEB_CONVENTIONS]: ['# Web conventions', '', '## Components', '', ...bullets, ''].join('\n'),
				'apps/web/src/lib/spacing.ts': "export const spacing = 'gap-2';\n",
			});
			return runCtx(repo, ['--diff', 'main', '--rules'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		const rules = sectionOf(result.stdout, '## rules')?.lines ?? [];
		assert.equal(rules.length, 61, result.stdout);
		assert.equal(rules[0], `${WEB_CONVENTIONS}:5: ${bullets[0]}`);
		assert.equal(rules[59], `${WEB_CONVENTIONS}:64: ${bullets[59]}`);
		assert.equal(rules[60], '… 2 more');
	});

	const rulesFor = (count) => {
		const bullets = Array.from({ length: count }, (_, index) => `- Rule ${index + 1} spaces rows with \`gap-2\`.`);
		const result = withFixtureRepo(({ repo, graph }) => {
			git(repo, ['checkout', '-q', '-b', 'feature']);
			commitFiles(repo, {
				[WEB_CONVENTIONS]: ['# Web conventions', '', '## Components', '', ...bullets, ''].join('\n'),
				'apps/web/src/lib/spacing.ts': "export const spacing = 'gap-2';\n",
			});
			return runCtx(repo, ['--diff', 'main', '--rules'], graph);
		});
		return { bullets, result, rules: sectionOf(result.stdout, '## rules')?.lines ?? [] };
	};

	test('should print all 60 rule lines and no count line when exactly 60 rules apply', () => {
		const { bullets, result, rules } = rulesFor(60);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(rules.length, 60, result.stdout);
		assert.equal(rules[59], `${WEB_CONVENTIONS}:64: ${bullets[59]}`, result.stdout);
		assert.equal(
			rules.some((line) => line.startsWith('… ')),
			false,
			result.stdout,
		);
	});

	test('should print 60 rule lines followed by … 1 more when 61 rules apply', () => {
		const { bullets, result, rules } = rulesFor(61);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(rules.length, 61, result.stdout);
		assert.equal(rules[59], `${WEB_CONVENTIONS}:64: ${bullets[59]}`, result.stdout);
		assert.equal(rules[60], '… 1 more', result.stdout);
	});
});

describe('ctx consumers when the graph answers incompletely', () => {
	test('should print the graph-unavailable line and the importing files from git grep when the graph has no node for the file', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			const unknownGraph = join(dirname(graph), 'graphify-unknown');
			writeExecutable(unknownGraph, `process.stdout.write(${JSON.stringify("No node matching 'x' found.\n")});`);
			return runCtx(repo, ['--file', COMPONENT, '--consumers'], unknownGraph);
		});

		assert.equal(result.status, 0, result.stderr);
		const consumers = sectionOf(result.stdout, '## consumers')?.lines ?? [];
		assert.equal(consumers[0], GRAPH_FALLBACK_LINE, result.stdout);
		assert.ok(consumers.includes(JOB_ROW) && consumers.includes(JOB_CARD), result.stdout);
		assert.equal(consumers.includes('none'), false, result.stdout);
	});

	const money = 'apps/web/src/lib/money.ts';
	const importers = Array.from({ length: 25 }, (_, index) => `apps/web/src/features/billing/Use${String(index + 1).padStart(2, '0')}.ts`);
	const truncatedConsumers = () =>
		withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, {
				[money]: 'export const money = (value) => value;\n',
				...Object.fromEntries(importers.map((file) => [file, "import { money } from '@/lib/money';\n\nexport const use = money;\n"])),
			});
			const edges = importers.slice(0, 20).map((file) => `  <-- ${file.split('/').at(-1).replace('.ts', '')} [imports] [EXTRACTED] ${file}:L1`);
			const truncatedGraph = join(dirname(graph), 'graphify-truncated');
			writeExecutable(
				truncatedGraph,
				`process.stdout.write(${JSON.stringify(`Node: apps_web_src_lib_money\n${edges.join('\n')}\n  ... and 5 more\n`)});`,
			);
			return runCtx(repo, ['--file', money, '--consumers'], truncatedGraph);
		});

	test('should list every importer when the graph prints 20 edges and an and-N-more line', () => {
		const result = truncatedConsumers();

		assert.equal(result.status, 0, result.stderr);
		const consumers = sectionOf(result.stdout, '## consumers')?.lines ?? [];
		assert.deepEqual(
			importers.filter((file) => !consumers.includes(file)),
			[],
			result.stdout,
		);
	});

	test('should print the graph-truncated line and then every importer when the graph output ends in an and-N-more line', () => {
		const result = truncatedConsumers();

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## consumers')?.lines, ['graph truncated — completed by git grep', ...importers], result.stdout);
	});
});

describe('ctx siblings caps', () => {
	const siblingsForLiterals = (count) => {
		const classes = Array.from({ length: count }, (_, index) => `px-${index + 1} py-1`);
		const linesOf = (prefix) => `${classes.map((value, index) => `export const ${prefix}${index + 1} = "${value}";`).join('\n')}\n`;
		const result = withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, { 'apps/web/src/components/Spacing/Spacing.tsx': linesOf('spacing') });
			git(repo, ['checkout', '-q', '-b', 'feature']);
			commitFiles(repo, { 'apps/web/src/components/Grid/Grid.tsx': linesOf('grid') });
			return runCtx(repo, ['--diff', 'main', '--siblings'], graph);
		});
		return { classes, result, siblings: sectionOf(result.stdout, '## siblings')?.lines ?? [] };
	};

	const expectedLiteralLines = (classes) =>
		classes.flatMap((value, index) => [JSON.stringify(value), `  apps/web/src/components/Spacing/Spacing.tsx:${index + 1}`]);

	test('should print all 10 class strings with their siblings when the diff adds exactly 10', () => {
		const { classes, result, siblings } = siblingsForLiterals(10);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(siblings, expectedLiteralLines(classes), result.stdout);
	});

	test('should print only the first 10 class strings when the diff adds 11', () => {
		const { classes, result, siblings } = siblingsForLiterals(11);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(siblings, expectedLiteralLines(classes.slice(0, 10)), result.stdout);
	});

	const siblingsForFiles = (count) => {
		const boxes = Array.from({ length: count }, (_, index) => {
			const name = `Box${String(index + 1).padStart(2, '0')}`;
			return `apps/web/src/components/${name}/${name}.tsx`;
		});
		const result = withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, Object.fromEntries(boxes.map((file) => [file, 'export const box = "mx-2 my-2";\n'])));
			git(repo, ['checkout', '-q', '-b', 'feature']);
			commitFiles(repo, { 'apps/web/src/components/Grid/Grid.tsx': 'export const grid = "mx-2 my-2";\n' });
			return runCtx(repo, ['--diff', 'main', '--siblings'], graph);
		});
		const [literal, ...paths] = sectionOf(result.stdout, '## siblings')?.lines ?? [];
		return { boxLines: boxes.map((file) => `  ${file}:1`), result, literal, paths };
	};

	test('should print all 20 sibling files of a class string when exactly 20 share it', () => {
		const { boxLines, result, literal, paths } = siblingsForFiles(20);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(literal, '"mx-2 my-2"', result.stdout);
		assert.deepEqual([...paths].sort(), boxLines, result.stdout);
	});

	test('should print only 20 sibling files of a class string when 21 share it', () => {
		const { boxLines, result, literal, paths } = siblingsForFiles(21);

		assert.equal(result.status, 0, result.stderr);
		assert.equal(literal, '"mx-2 my-2"', result.stdout);
		assert.equal(paths.length, 20, result.stdout);
		assert.equal(new Set(paths).size, 20, result.stdout);
		assert.deepEqual(
			paths.filter((line) => !boxLines.includes(line)),
			[],
			result.stdout,
		);
	});

	test('should print none under siblings when the only shared string the diff adds is a list of CLI flags', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, { 'scripts/tool.mjs': "export const flags = '--file --tests';\n" });
			branchWith(repo, 'apps/web/src/lib/cli.ts', "export const args = '--file --tests';\n");
			return runCtx(repo, ['--diff', 'main', '--siblings'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## siblings')?.lines, ['none'], result.stdout);
	});
});

describe('ctx usage record failure', () => {
	test('should exit 0 with its normal output when tokens.md exists but cannot be written', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			mkdirSync(join(repo, 'openspec', 'progress', 'tokens.md'), { recursive: true });
			return runCtx(repo, ['--file', COMPONENT, '--lines', '3-3'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stderr, '');
		assert.deepEqual(headingsOf(result.stdout), [`## file ${COMPONENT}`], result.stdout);
		assert.deepEqual(sectionOf(result.stdout, `## file ${COMPONENT}`)?.lines, ['3: export function StatusBadge({ status }) {'], result.stdout);
	});
});

describe('ctx harness environment', () => {
	const harnessReadme = 'docs/harness/README.md';
	const harnessReadmeText = [
		'# Harness',
		'',
		'## Hooks',
		'',
		'- Hooks log each call to `tokens.md`.',
		'',
		'## Routines',
		'',
		'- Routines run in the cloud.',
		'',
	].join('\n');
	const hookRule = `${harnessReadme}:5: - Hooks log each call to \`tokens.md\`.`;

	test('should print the matching section of the harness README when given --conventions harness on a harness path', () => {
		const hook = 'harness/hooks/guard.sh';
		const result = withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, { [harnessReadme]: harnessReadmeText, [hook]: 'echo guard\n' });
			return runCtx(repo, ['--file', hook, '--conventions', 'harness'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(headingsOf(result.stdout), [`## file ${hook}`, '## conventions harness › Hooks'], result.stdout);
		assert.deepEqual(sectionOf(result.stdout, '## conventions harness › Hooks')?.lines, [hookRule], result.stdout);
	});

	test('should print the harness README line whose token the added harness code mentions when given --rules', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, { [harnessReadme]: harnessReadmeText });
			branchWith(repo, 'scripts/harness/guard.mjs', "export const LOG = 'tokens.md';\n");
			return runCtx(repo, ['--diff', 'main', '--rules'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## rules')?.lines, [hookRule], result.stdout);
	});
});

describe('ctx diff mode renames and untracked files', () => {
	const badge = 'apps/web/src/components/Badge/Badge.tsx';
	const badgeText = 'export const badge = "flex items-center gap-2";\n';

	test('should print a rename with both paths and leave the renamed file out of the siblings', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			git(repo, ['checkout', '-q', '-b', 'feature']);
			git(repo, ['mv', 'apps/web/src/components/Row/Row.tsx', 'apps/web/src/components/Row/TableRow.tsx']);
			commitFiles(repo, { [badge]: badgeText, 'apps/web/src/lib/limit.ts': 'export const limit = 3;\n' });
			return runCtx(repo, ['--diff', 'main', '--siblings'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(
			sectionOf(result.stdout, '## diff main')?.lines,
			[`A\t${badge}`, 'R100\tapps/web/src/components/Row/Row.tsx\tapps/web/src/components/Row/TableRow.tsx', 'A\tapps/web/src/lib/limit.ts'],
			result.stdout,
		);
		assert.deepEqual(
			sectionOf(result.stdout, '## siblings')?.lines,
			['"flex items-center gap-2"', '  apps/web/src/components/Card/Card.tsx:3'],
			result.stdout,
		);
	});

	test('should feed the content of an untracked file to the siblings and the rules', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			writeRepoFile(repo, badge, badgeText);
			return runCtx(repo, ['--diff', 'main', '--siblings', '--rules'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## diff main')?.lines, [`?\t${badge}`], result.stdout);
		const [literal, ...paths] = sectionOf(result.stdout, '## siblings')?.lines ?? [];
		assert.equal(literal, '"flex items-center gap-2"', result.stdout);
		assert.deepEqual([...paths].sort(), ['  apps/web/src/components/Card/Card.tsx:3', '  apps/web/src/components/Row/Row.tsx:3'], result.stdout);
		assert.deepEqual(sectionOf(result.stdout, '## rules')?.lines, [conventionLine(6)], result.stdout);
	});
});

describe('ctx tests of another file with the same stem', () => {
	test('should leave out a same-stem test in another folder that does not import the file', () => {
		const result = withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, {
				'apps/web/src/features/jobs/format.ts': 'export const formatJob = (job) => job;\n',
				'apps/web/src/features/jobs/format.test.ts': "import { formatJob } from './format';\n\ntest('formats a job', () => formatJob);\n",
				'apps/web/src/features/invoices/format.test.ts': "test('formats an invoice', () => true);\n",
			});
			return runCtx(repo, ['--file', FORMAT_HELPER, '--tests'], graph);
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, ['apps/web/src/lib/format.test.ts'], result.stdout);
	});
});

describe('ctx importers resolved by specifier', () => {
	const runWithUnknownGraph = (files, args) =>
		withFixtureRepo(({ repo, graph }) => {
			commitFiles(repo, files);
			const unknownGraph = join(dirname(graph), 'graphify-unknown');
			writeExecutable(unknownGraph, `process.stdout.write(${JSON.stringify("No node matching 'x' found.\n")});`);
			return runCtx(repo, args, unknownGraph);
		});

	const messages = 'src/messages/en/business.json';
	const coverageTest = 'src/i18n/coverage.test.ts';
	const jsonFiles = {
		[messages]: '{ "title": "Business" }\n',
		[coverageTest]: "import business from '../messages/en/business.json';\n\ntest('covers', () => business);\n",
	};

	test('should list a test that imports a json file with its extension under --tests', () => {
		const result = runWithUnknownGraph(jsonFiles, ['--file', messages, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [coverageTest], result.stdout);
	});

	test('should list the importer of a json file in the git grep fallback when the graph has no node for it', () => {
		const result = runWithUnknownGraph(jsonFiles, ['--file', messages, '--consumers']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## consumers')?.lines, [GRAPH_FALLBACK_LINE, coverageTest], result.stdout);
	});

	const webConfig = 'apps/web/src/config/config.ts';
	const webConfigTest = 'apps/web/tests/settings.test.ts';
	const aliasFiles = {
		[webConfig]: 'export const config = { app: "web" };\n',
		'apps/backend/src/config/config.ts': 'export const config = { app: "backend" };\n',
		[webConfigTest]: "import { config } from '@/config/config';\n\ntest('reads web config', () => config);\n",
		'apps/backend/tests/settings.test.ts': "import { config } from '@/config/config';\n\ntest('reads backend config', () => config);\n",
	};

	test('should list only the same environment test that imports the file through an alias under --tests', () => {
		const result = runWithUnknownGraph(aliasFiles, ['--file', webConfig, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [webConfigTest], result.stdout);
	});

	test('should list only the same environment importer through an alias in the git grep fallback when the graph has no node for the file', () => {
		const result = runWithUnknownGraph(aliasFiles, ['--file', webConfig, '--consumers']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## consumers')?.lines, [GRAPH_FALLBACK_LINE, webConfigTest], result.stdout);
	});

	const contractLimits = 'packages/contract/src/v1/limits.ts';
	const contractLimitsTest = 'packages/contract/tests/v1/limits.test.ts';
	const packageAliasFiles = {
		'packages/contract/tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"] } } }\n',
		[contractLimits]: 'export const limits = { maxJobs: 10 };\n',
		[contractLimitsTest]: "import { limits } from '@/v1/limits';\n\ntest('reads limits', () => limits);\n",
	};

	test('should list a test that imports the file through the @/ alias of a package outside every environment paths entry under --tests', () => {
		const result = runWithUnknownGraph(packageAliasFiles, ['--file', contractLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [contractLimitsTest], result.stdout);
	});

	test('should list the importer through the @/ alias of a package outside every environment paths entry in the git grep fallback when the graph has no node for the file', () => {
		const result = runWithUnknownGraph(packageAliasFiles, ['--file', contractLimits, '--consumers']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## consumers')?.lines, [GRAPH_FALLBACK_LINE, contractLimitsTest], result.stdout);
	});

	test('should exit 0, skip a tsconfig.json that does not parse and resolve an @/ importer outside every environment paths entry by the fallback rules under --tests', () => {
		const relativeLimitsTest = 'packages/contract/tests/v1/relativeLimits.test.ts';
		const result = runWithUnknownGraph(
			{
				'packages/contract/tsconfig.json': '{ "compilerOptions": ',
				[contractLimits]: 'export const limits = { maxJobs: 10 };\n',
				[contractLimitsTest]: "import { limits } from '@/v1/limits';\n\ntest('reads limits', () => limits);\n",
				[relativeLimitsTest]: "import { limits } from '../../src/v1/limits';\n\ntest('reads limits', () => limits);\n",
			},
			['--file', contractLimits, '--tests'],
		);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [relativeLimitsTest], result.stdout);
	});

	test('should exit 0, skip a tsconfig.json that does not parse and resolve an @/ importer under the src of its environment paths entry under --tests', () => {
		const result = runWithUnknownGraph({ ...aliasFiles, 'apps/web/tsconfig.json': '{ "compilerOptions": ' }, ['--file', webConfig, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [webConfigTest], result.stdout);
	});

	const contractWithTsconfig = (tsconfigText) => ({ ...packageAliasFiles, 'packages/contract/tsconfig.json': tsconfigText });

	test('should list an @/ importer when the tsconfig paths entry has a trailing comma followed by a line comment under --tests', () => {
		const tsconfigText = ['{', '  "compilerOptions": {', '    "paths": {', '      "@/*": ["./src/*"], // aliases', '    }', '  }', '}', ''].join(
			'\n',
		);
		const result = runWithUnknownGraph(contractWithTsconfig(tsconfigText), ['--file', contractLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [contractLimitsTest], result.stdout);
	});

	test('should list an @/ importer when the tsconfig paths entry has a trailing comma followed by a block comment under --tests', () => {
		const tsconfigText = '{ "compilerOptions": { "paths": { "@/*": ["./src/*"], /* x */ } } }\n';
		const result = runWithUnknownGraph(contractWithTsconfig(tsconfigText), ['--file', contractLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [contractLimitsTest], result.stdout);
	});

	test('should list an @/ importer when the tsconfig paths entry has a trailing comma followed by a commented-out entry under --tests', () => {
		const tsconfigText = [
			'{',
			'  "compilerOptions": {',
			'    "paths": {',
			'      "@/*": ["./src/*"],',
			'      // "@x/*": ["./x/*"]',
			'    }',
			'  }',
			'}',
			'',
		].join('\n');
		const result = runWithUnknownGraph(contractWithTsconfig(tsconfigText), ['--file', contractLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [contractLimitsTest], result.stdout);
	});

	test('should list an @/ importer when the tsconfig holds comments, a comment marker inside a string and trailing commas with no comment under --tests', () => {
		const tsconfigText = [
			'// contract package',
			'{',
			'  /* compiler */',
			'  "$schema": "https://json.schemastore.org/tsconfig",',
			'  "compilerOptions": {',
			'    "baseUrl": ".", // root',
			'    "paths": {',
			'      "@/*": ["./src/*",],',
			'    },',
			'  },',
			'}',
			'',
		].join('\n');
		const result = runWithUnknownGraph(contractWithTsconfig(tsconfigText), ['--file', contractLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [contractLimitsTest], result.stdout);
	});

	test('should walk past a nearer tsconfig.json without paths to an ancestor tsconfig.json with paths under --tests', () => {
		const files = { ...packageAliasFiles, 'packages/contract/tests/tsconfig.json': '{ "compilerOptions": { "types": ["node"] } }\n' };
		const result = runWithUnknownGraph(files, ['--file', contractLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [contractLimitsTest], result.stdout);
	});

	const workspaceTsconfig = '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"] } } }\n';
	const twoWorkspaceAliasFiles = { ...aliasFiles, 'apps/web/tsconfig.json': workspaceTsconfig, 'apps/backend/tsconfig.json': workspaceTsconfig };

	test('should list only the same workspace test when two workspace tsconfigs map the same @/ alias under --tests', () => {
		const result = runWithUnknownGraph(twoWorkspaceAliasFiles, ['--file', webConfig, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [webConfigTest], result.stdout);
	});

	test('should list only the same workspace importer when two workspace tsconfigs map the same @/ alias in the git grep fallback when the graph has no node for the file', () => {
		const result = runWithUnknownGraph(twoWorkspaceAliasFiles, ['--file', webConfig, '--consumers']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## consumers')?.lines, [GRAPH_FALLBACK_LINE, webConfigTest], result.stdout);
	});

	const exactAliasTest = 'packages/contract/tests/v1/exactLimits.test.ts';
	const prefixedAliasTest = 'packages/contract/tests/v1/prefixedLimits.test.ts';
	const exactAliasFiles = {
		'packages/contract/tsconfig.json': '{ "compilerOptions": { "paths": { "contract-limits/limits": ["./src/v1/limits"] } } }\n',
		[contractLimits]: 'export const limits = { maxJobs: 10 };\n',
		[exactAliasTest]: "import { limits } from 'contract-limits/limits';\n\ntest('reads limits', () => limits);\n",
		[prefixedAliasTest]: "import { limits } from 'other/contract-limits/limits';\n\ntest('reads limits', () => limits);\n",
	};

	test('should resolve a paths key with no wildcard only on an exact match under --tests', () => {
		const result = runWithUnknownGraph(exactAliasFiles, ['--file', contractLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [exactAliasTest], result.stdout);
	});

	const legacyLimits = 'packages/contract/legacy/limits.ts';
	const firstPatternFiles = {
		...packageAliasFiles,
		'packages/contract/tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"], "@/v1/*": ["./legacy/*"] } } }\n',
		[legacyLimits]: 'export const limits = { maxJobs: 5 };\n',
	};

	test('should resolve through the first matching paths pattern in key order under --tests', () => {
		const result = runWithUnknownGraph(firstPatternFiles, ['--file', contractLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [contractLimitsTest], result.stdout);
	});

	test('should not resolve through a later matching paths pattern in key order under --tests', () => {
		const result = runWithUnknownGraph(firstPatternFiles, ['--file', legacyLimits, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, ['none'], result.stdout);
	});

	const mobileTestUtils = 'apps/mobile/tests/test-utils.tsx';
	const mobileFeatureTest = 'apps/mobile/tests/features/a.test.tsx';
	const singleSegmentAliasFiles = {
		'apps/mobile/tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@tests/*": ["./tests/*"] } } }\n',
		[mobileTestUtils]: 'export const renderWithProviders = (ui) => ui;\n',
		[mobileFeatureTest]: "import { renderWithProviders } from '@tests/test-utils';\n\ntest('renders', () => renderWithProviders);\n",
	};

	test('should list a test that imports the file through a single segment alias under --tests', () => {
		const result = runWithUnknownGraph(singleSegmentAliasFiles, ['--file', mobileTestUtils, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [mobileFeatureTest], result.stdout);
	});

	test('should list the importer through a single segment alias in the git grep fallback when the graph has no node for the file', () => {
		const result = runWithUnknownGraph(singleSegmentAliasFiles, ['--file', mobileTestUtils, '--consumers']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## consumers')?.lines, [GRAPH_FALLBACK_LINE, mobileFeatureTest], result.stdout);
	});

	const sharedJobStatus = 'packages/shared/src/domain/job/JobStatus.ts';
	const sharedJobStatusTest = 'apps/web/src/features/jobs/jobStatusLabel.test.ts';
	const otherPackageJobStatusTest = 'apps/web/src/features/jobs/jobStatusBadge.test.ts';
	const packageSpecifierFiles = {
		[sharedJobStatus]: "export const JobStatus = { OPEN: 'OPEN' };\n",
		'packages/ui/src/domain/job/JobStatus.ts': "export const JobStatus = { OPEN: 'ui-open' };\n",
		[sharedJobStatusTest]: "import { JobStatus } from '@packages/shared/domain/job/JobStatus';\n\ntest('labels a status', () => JobStatus);\n",
		[otherPackageJobStatusTest]: "import { JobStatus } from '@packages/ui/domain/job/JobStatus';\n\ntest('badges a status', () => JobStatus);\n",
	};

	test('should list only the test whose package specifier names the file package under --tests', () => {
		const result = runWithUnknownGraph(packageSpecifierFiles, ['--file', sharedJobStatus, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [sharedJobStatusTest], result.stdout);
	});

	test('should list only the importer whose package specifier names the file package in the git grep fallback when the graph has no node for the file', () => {
		const result = runWithUnknownGraph(packageSpecifierFiles, ['--file', sharedJobStatus, '--consumers']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## consumers')?.lines, [GRAPH_FALLBACK_LINE, sharedJobStatusTest], result.stdout);
	});

	test('should fall back to the package rule when the importer tsconfig has no paths pattern matching the specifier under --tests', () => {
		const files = { ...packageSpecifierFiles, 'apps/web/tsconfig.json': workspaceTsconfig };
		const result = runWithUnknownGraph(files, ['--file', sharedJobStatus, '--tests']);

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, '## tests')?.lines, [sharedJobStatusTest], result.stdout);
	});
});
