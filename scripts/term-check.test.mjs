import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { buildManifest as buildManifestFrom, checkManifest, PACKAGE_ROOT, PROCESS_SKILLS, writeManifest } from './build.mjs';
import { loadProjectBinding, PROJECT_BINDING_FILE } from './project-binding.mjs';
import * as termCheck from './term-check.mjs';
import { PROCESS_SKILL_SOURCES_DIR, ROLE_SOURCES_DIR, TERM_CHECK_CONFIG_FILE } from './term-check.mjs';

function settle(run) {
	try {
		return run();
	} catch (error) {
		return `threw: ${String(error?.message ?? error)}`;
	}
}

const parseTermCheckConfig = (text) => settle(() => termCheck.parseTermCheckConfig(text));
const loadTermCheckConfig = (repoRoot) => settle(() => termCheck.loadTermCheckConfig(repoRoot));
const deriveTerms = (binding, config) => settle(() => termCheck.deriveTerms(binding, config));
const scanText = (text, file, terms, allow) => settle(() => termCheck.scanText(text, file, terms, allow));
const listScannedSources = (repoRoot) => settle(() => termCheck.listScannedSources(repoRoot));
const runTermCheck = (repoRoot) => settle(() => termCheck.runTermCheck(repoRoot));
const formatTermFinding = (finding) => settle(() => termCheck.formatTermFinding(finding));

const FIXTURE_ROLE = 'term-fixture';
const FIXTURE_ROLE_FILE = `${ROLE_SOURCES_DIR}/${FIXTURE_ROLE}.md`;
const MODE_SOURCES_DIR = 'modes';
const ROUTINE_FILE = '.claude/routines/nightly-repair.md';
const HOOK_FILE = 'hooks/block-unscoped-test-runs.sh';
const DOMAIN_SKILL = 'web-e2e-tests';
const DOMAIN_SKILL_DIR = `.agents/skills/${DOMAIN_SKILL}`;
const DOMAIN_SKILL_FILE = `${DOMAIN_SKILL_DIR}/SKILL.md`;
const CORE_ENTRIES = [
	'roles',
	'modes',
	'providers',
	'hooks',
	'skills',
	'skill-evals',
	'scripts',
	'bin',
	'docs',
	'runtime',
	'roles.yaml',
	'instructions.md',
	'term-check.yaml',
	'LICENSE.rsc-harness',
	'package.json',
];
const PROJECT_SOURCE_ENTRIES = ['harness', '.agents', '.claude/routines', '.gitignore', '.gitattributes', 'openspec/config.yaml'];
const SAMPLE_PRODUCT = { name: 'Zzsample', description: 'field support platform.', agents_title: 'Zzsample Monorepo' };
const SAMPLE_VERIFICATION = {
	backend: { unit: '{{project:environments.backend.test_command}}' },
	web: { unit: 'pnpm --filter web test:unit', e2e: 'pnpm --filter web e2e e2e/domain/{feature}/' },
	mobile: { unit: '{{project:environments.mobile.test_command}}' },
	shared: { unit: '{{project:environments.shared.test_command}}' },
};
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

function sampleEnvironment(id, label, rank, paths, testCommand) {
	return {
		id,
		label,
		tasks_rank: rank,
		explore_signal: `${label} changes`,
		paths,
		docs: { path: `${paths[0]}docs/`, read_in_full: ['conventions.md'], conventions: 'conventions.md' },
		skills: [],
		test_command: testCommand,
		scoped_checks: [],
		batch: { green_batches: '1', strategy: 'Contract → red → green → close', parallel: 'No' },
		rules_app: false,
		security_review: false,
		domain_design_paths: [],
		domain_design_skills: [],
		ui: { evidence: false },
		tests: { unit_projects: [] },
		verification: SAMPLE_VERIFICATION[id],
	};
}

function sampleBinding() {
	const binding = parseYaml(readFileSync(join(PACKAGE_ROOT, PROJECT_BINDING_FILE), 'utf8'));
	binding.schema_version = '1.0';
	binding.product = { ...binding.product, ...SAMPLE_PRODUCT };
	binding.environments = [
		sampleEnvironment('shared', 'Shared', 0, ['packages/shared/'], 'pnpm --filter @packages/shared test'),
		sampleEnvironment('backend', 'Backend', 1, ['apps/backend/'], 'pnpm --filter backend test'),
		sampleEnvironment('web', 'Web', 2, ['apps/web/'], 'pnpm --filter web test'),
		sampleEnvironment('mobile', 'Mobile', 2, ['apps/mobile/'], 'cd apps/mobile && npm test'),
	];
	binding.test_commands = [{ label: 'Backend unit', command: '{{project:environments.backend.test_command}}' }];
	for (const key of ENVIRONMENT_NAMED_VERIFICATION_KEYS) delete binding.tests.verification[key];
	binding.code = { ...binding.code, roots: binding.code?.roots ?? binding.code_roots };
	delete binding.code_roots;
	return binding;
}

function writeProjectFile(root, relativePath, content) {
	const file = join(root, relativePath);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

function createSampleProject() {
	const root = mkdtempSync(join(tmpdir(), 'term-check-sample-'));
	for (const entry of CORE_ENTRIES) cpSync(join(PACKAGE_ROOT, entry), join(root, entry), { recursive: true });
	writeProjectFile(root, PROJECT_BINDING_FILE, stringifyYaml(sampleBinding(), { lineWidth: 0 }));
	writeProjectFile(root, DOMAIN_SKILL_FILE, `---\nname: ${DOMAIN_SKILL}\ndescription: Use when writing a web e2e test.\n---\n\n# ${DOMAIN_SKILL}\n`);
	writeProjectFile(root, ROUTINE_FILE, '# Nightly repair\n\nRepair the nightly failures.\n');
	writeProjectFile(root, '.gitignore', 'node_modules/\n');
	writeProjectFile(root, '.gitattributes', '* text=auto\n');
	settle(() => writeManifest(root, buildManifestFrom(root, root)));
	return root;
}

function buildManifest(root) {
	return buildManifestFrom(root, root);
}

const REPO_ROOT = createSampleProject();
const GENERIC_WORDS = ['web', 'backend', 'mobile', 'shared'];
const SENTINEL_PATH = 'apps/zz-sentinel/';
const LEAKS = [
	{ label: 'a product path', fragment: 'apps/web/e2e/domain/', line: 'Put the flow under `apps/web/e2e/domain/` before the run.' },
	{ label: 'a package', fragment: '@packages/shared', line: 'Import the contract from `@packages/shared` by subpath.' },
	{ label: 'a tool command', fragment: 'pnpm --filter backend test', line: 'Run `pnpm --filter backend test` once.' },
	{ label: 'a tracker prefix', fragment: 'FLUX-', line: 'Close FLUX-1234 when the batch is green.' },
];
const OLD_REVIEW_SKILL = ['code-review', SAMPLE_PRODUCT.name.toLowerCase()].join('-');
const REVIEW_SKILL = 'code-review-pr';

const roots = [REPO_ROOT];

after(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(prefix) {
	const root = mkdtempSync(join(tmpdir(), prefix));
	roots.push(root);
	return root;
}

function createRepoCopy() {
	const root = tempDir('term-check-repo-');
	for (const entry of [...CORE_ENTRIES, ...PROJECT_SOURCE_ENTRIES].filter((name) => existsSync(join(REPO_ROOT, name)))) {
		cpSync(join(REPO_ROOT, entry), join(root, entry), { recursive: true });
	}
	return root;
}

function createRunnableRepoCopy() {
	const root = createRepoCopy();
	symlinkSync(join(PACKAGE_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
	return root;
}

function writeFixtureRole(root, lines) {
	writeFileSync(join(root, FIXTURE_ROLE_FILE), `${['# Term fixture', '', ...lines].join('\n')}\n`);
	return (text) => lines.indexOf(text) + 3;
}

function appendLine(root, relativePath, line) {
	const file = join(root, relativePath);
	writeFileSync(file, `${readFileSync(file, 'utf8').replace(/\s+$/, '')}\n\n${line}\n`);
}

function findingsIn(findings, file) {
	assert.ok(Array.isArray(findings), `the term check returned ${typeof findings}, not a list of findings`);
	return findings.filter((finding) => finding.file === file);
}

function relates(term, fragment) {
	return typeof term === 'string' && term.length > 0 && (fragment.includes(term) || term.includes(fragment));
}

function realConfig() {
	return loadTermCheckConfig(REPO_ROOT);
}

function realBinding() {
	return loadProjectBinding(REPO_ROOT);
}

const TOKEN_KEY_TERM = 'tracker';

function addCuratedTerm(root, term) {
	const file = join(root, TERM_CHECK_CONFIG_FILE);
	const config = parseYaml(readFileSync(file, 'utf8'));
	config.terms = [...(config.terms ?? []), term];
	writeFileSync(file, stringifyYaml(config));
}

function runNode(root, command) {
	return spawnSync(process.execPath, [join(root, 'bin', 'agent-factory.mjs'), command, '--project', root], { cwd: root, encoding: 'utf8' });
}

describe('term check reports project specifics in a role', () => {
	for (const leak of LEAKS) {
		test(`should report ${leak.label} with its file, line and term when a role source names it`, () => {
			const root = createRepoCopy();
			const lineOf = writeFixtureRole(root, ['Neutral process text.', leak.line, 'More neutral text.']);
			const findings = findingsIn(runTermCheck(root), FIXTURE_ROLE_FILE);
			const match = findings.find((finding) => finding.line === lineOf(leak.line) && relates(finding.term, leak.fragment));
			assert.ok(match, `no finding at ${FIXTURE_ROLE_FILE}:${lineOf(leak.line)} for ${leak.fragment}: ${JSON.stringify(findings)}`);
			assert.ok(leak.line.includes(match.term), `the reported term ${match.term} is not in the line`);
		});
	}

	test('should report the 1-based line and the term when scanning text with a given term list', () => {
		assert.deepEqual(scanText('first line\nsee apps/web/x here\nlast line\n', FIXTURE_ROLE_FILE, ['apps/web/'], []), [
			{ file: FIXTURE_ROLE_FILE, line: 2, term: 'apps/web/' },
		]);
	});

	test('should format a finding as file:line term when the finding is printed', () => {
		assert.equal(formatTermFinding({ file: FIXTURE_ROLE_FILE, line: 3, term: 'apps/web/' }), `${FIXTURE_ROLE_FILE}:3 apps/web/`);
	});

	test('should report every derived term of a leaked line when the line is scanned with the real binding', () => {
		const config = realConfig();
		const terms = deriveTerms(realBinding(), config);
		for (const leak of LEAKS) {
			const findings = scanText(leak.line, FIXTURE_ROLE_FILE, terms, config.allow);
			assert.ok(Array.isArray(findings), `scanText returned ${JSON.stringify(findings)}`);
			assert.ok(
				findings.some((finding) => finding.line === 1 && relates(finding.term, leak.fragment)),
				`${leak.label} not reported: ${JSON.stringify(findings)}`,
			);
		}
	});
});

describe('generic environment words', () => {
	test('should not report "web-first assertions", "webhook" or plain environment words when a role source says them', () => {
		const root = createRepoCopy();
		writeFixtureRole(root, [
			'Prefer web-first assertions over manual waits.',
			'The webhook retries on failure.',
			'Each of the backend, web, mobile and shared environments has a digest.',
		]);
		assert.deepEqual(findingsIn(runTermCheck(root), FIXTURE_ROLE_FILE), []);
	});

	test('should derive no bare generic environment word when terms are derived from the binding', () => {
		const terms = deriveTerms(realBinding(), realConfig());
		assert.ok(Array.isArray(terms) && terms.length > 0, `no terms derived: ${JSON.stringify(terms)}`);
		assert.deepEqual(
			terms.filter((term) => GENERIC_WORDS.includes(term)),
			[],
		);
	});

	test('should report a generic environment word when it appears inside a command', () => {
		const config = realConfig();
		const findings = scanText('Run pnpm --filter web exec vitest run now.', FIXTURE_ROLE_FILE, deriveTerms(realBinding(), config), config.allow);
		assert.ok(Array.isArray(findings), `scanText returned ${JSON.stringify(findings)}`);
		assert.ok(findings.length > 0, 'a command naming the web package was not reported');
	});
});

describe('harness vocabulary', () => {
	test('should not report openspec/progress paths or pnpm harness:test when a role source names them', () => {
		const root = createRepoCopy();
		writeFixtureRole(root, ['Write `openspec/progress/impl_{change}_batch{N}.md` when the batch ends.', 'Then run `pnpm harness:test` once.']);
		assert.deepEqual(findingsIn(runTermCheck(root), FIXTURE_ROLE_FILE), []);
	});

	test('should carry the harness vocabulary and no allow entry for the old review skill name when the curated config is loaded', () => {
		const config = realConfig();
		assert.ok(Array.isArray(config.terms), 'the config has no terms list');
		assert.ok(config.allow.includes('openspec/progress'), `allow lacks openspec/progress: ${JSON.stringify(config.allow)}`);
		assert.deepEqual(
			config.allow.filter((entry) => entry.includes(OLD_REVIEW_SKILL)),
			[],
		);
	});

	test('should read terms and allow when a term-check config text is parsed', () => {
		assert.deepEqual(parseTermCheckConfig('terms:\n  - Zzcurated\nallow:\n  - openspec/progress\n'), {
			terms: ['Zzcurated'],
			allow: ['openspec/progress'],
		});
	});

	test('should add curated terms and drop allowed ones when terms are derived', () => {
		const binding = realBinding();
		assert.ok(deriveTerms(binding, { terms: ['Zzcurated'], allow: [] }).includes('Zzcurated'), 'a curated term is not derived');
		const withPrefix = deriveTerms(binding, { terms: [], allow: [] });
		assert.ok(withPrefix.includes(binding.tracker.issue_prefix), 'the tracker prefix is not derived from the binding');
		assert.ok(
			!deriveTerms(binding, { terms: [], allow: [binding.tracker.issue_prefix] }).includes(binding.tracker.issue_prefix),
			'an allowed term is still derived',
		);
	});
});

describe('binding tokens', () => {
	test('should skip a term inside a project token or block when the text is scanned', () => {
		const text = 'Prefix {{project:tracker.issue_prefix}} here.\n{{project-block:environment-paths}}\nOutside tracker.issue_prefix leaks.\n';
		assert.deepEqual(scanText(text, FIXTURE_ROLE_FILE, ['tracker.issue_prefix', 'environment-paths'], []), [
			{ file: FIXTURE_ROLE_FILE, line: 3, term: 'tracker.issue_prefix' },
		]);
	});

	test('should not report a role line that names project specifics only through binding tokens', () => {
		const root = createRepoCopy();
		addCuratedTerm(root, TOKEN_KEY_TERM);
		const outside = `The ${TOKEN_KEY_TERM} states stay as they are.`;
		const lineOf = writeFixtureRole(root, [
			'Close the {{project:tracker.issue_prefix}}XXXX issue in {{project:tracker.name}}.',
			'{{project-block:tracker-scope-labels}}',
			outside,
		]);
		assert.deepEqual(findingsIn(runTermCheck(root), FIXTURE_ROLE_FILE), [{ file: FIXTURE_ROLE_FILE, line: lineOf(outside), term: TOKEN_KEY_TERM }]);
	});
});

describe('scanned sources', () => {
	test('should list every role source and every process skill source when the sources are listed', () => {
		const sources = listScannedSources(REPO_ROOT);
		const roles = ['leader', 'implementer', 'test-writer', 'reviewer', 'curator', 'explore'].map((role) => `${ROLE_SOURCES_DIR}/${role}.md`);
		const skills = PROCESS_SKILLS.map((skill) => `${PROCESS_SKILL_SOURCES_DIR}/${skill}/SKILL.md`);
		assert.deepEqual(
			[...roles, ...skills].filter((path) => !sources.includes(path)),
			[],
		);
	});

	test('should read a core hook but not a routine, a domain skill or a generated output when the sources are listed', () => {
		const root = createRepoCopy();
		const leak = 'Run `pnpm --filter backend test` under `apps/web/e2e/domain/` for FLUX-1234.';
		appendLine(root, ROUTINE_FILE, leak);
		appendLine(root, HOOK_FILE, `# ${leak}`);
		appendLine(root, DOMAIN_SKILL_FILE, leak);
		const sources = listScannedSources(root);
		assert.ok(Array.isArray(sources) && sources.length > 0, `no sources listed: ${JSON.stringify(sources)}`);
		const outside = sources.filter(
			(path) =>
				!((path.startsWith(`${ROLE_SOURCES_DIR}/`) || path.startsWith(`${MODE_SOURCES_DIR}/`)) && path.endsWith('.md')) &&
				!PROCESS_SKILLS.some((skill) => path.startsWith(`${PROCESS_SKILL_SOURCES_DIR}/${skill}/`)) &&
				!path.startsWith('hooks/') &&
				!(path.startsWith('scripts/') && !path.endsWith('.test.mjs')) &&
				path !== 'instructions.md',
		);
		assert.deepEqual(outside, []);
		assert.ok(sources.includes(HOOK_FILE), `${HOOK_FILE} is not scanned`);
		assert.deepEqual(
			[...new Set(runTermCheck(root).filter((finding) => [ROUTINE_FILE, HOOK_FILE, DOMAIN_SKILL_FILE].includes(finding.file)).map((finding) => finding.file))],
			[HOOK_FILE],
		);
	});
});

describe('terms follow the binding', () => {
	test('should report a path added to the binding when the curated list is left unchanged', () => {
		const root = createRepoCopy();
		const line = `See \`${SENTINEL_PATH}README.md\` for the setup.`;
		const lineOf = writeFixtureRole(root, [line]);
		const sentinelFindings = () =>
			findingsIn(runTermCheck(root), FIXTURE_ROLE_FILE).filter((finding) => finding.line === lineOf(line) && finding.term.includes('zz-sentinel'));
		assert.deepEqual(sentinelFindings(), []);
		const bindingFile = join(root, PROJECT_BINDING_FILE);
		const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
		binding.environments.find((environment) => environment.id === 'shared').paths.push(SENTINEL_PATH);
		writeFileSync(bindingFile, stringifyYaml(binding, { lineWidth: 0 }));
		const configBefore = readFileSync(join(REPO_ROOT, TERM_CHECK_CONFIG_FILE), 'utf8');
		assert.equal(sentinelFindings().length, 1, 'the path added to the binding was not reported');
		assert.equal(readFileSync(join(root, TERM_CHECK_CONFIG_FILE), 'utf8'), configBefore);
		assert.ok(!configBefore.includes('zz-sentinel'), 'the curated list names the sentinel path');
	});
});

describe('current sources', () => {
	test('should report no finding when the term check runs on the current sources', () => {
		const findings = runTermCheck(PACKAGE_ROOT);
		assert.ok(Array.isArray(findings), `runTermCheck returned ${JSON.stringify(findings)}`);
		assert.deepEqual(findings.map(formatTermFinding), []);
	});
});

describe('harness:check runs the term check', () => {
	test('should exit non-zero naming file:line term when a role in a repo copy gains a leaked term', () => {
		const root = createRunnableRepoCopy();
		const leak = LEAKS[0];
		const lineOf = writeFixtureRole(root, ['Neutral process text.', leak.line]);
		const build = runNode(root, 'build');
		assert.equal(build.status, 0, `build failed: ${build.stderr}`);
		const check = runNode(root, 'check');
		const output = `${check.stdout}\n${check.stderr}`;
		assert.notEqual(check.status, 0, `harness:check passed with a leaked term: ${output}`);
		assert.match(output, new RegExp(`${FIXTURE_ROLE_FILE.replaceAll('.', '\\.')}:${lineOf(leak.line)} \\S`));
		for (const finding of findingsIn(runTermCheck(root), FIXTURE_ROLE_FILE)) {
			assert.ok(output.includes(formatTermFinding(finding)), `harness:check output does not name ${formatTermFinding(finding)}`);
		}
	});

	test('should exit 0 when harness:check runs on the current repository', () => {
		const check = runNode(PACKAGE_ROOT, 'check');
		assert.equal(check.status, 0, `${check.stdout}\n${check.stderr}`);
	});

	test('should print exactly the generated-files line and the no-project-specifics line when harness:check passes on the current repository', () => {
		const check = runNode(PACKAGE_ROOT, 'check');
		assert.equal(check.status, 0, `${check.stdout}\n${check.stderr}`);
		assert.equal(
			check.stdout,
			`agent-factory check ok -> ${buildManifestFrom(PACKAGE_ROOT).files.length} generated files match the core\nagent-factory check ok -> no project specifics in role or process skill sources\n`,
		);
	});
});

const PROCESS_SKILL_FILE = `${PROCESS_SKILL_SOURCES_DIR}/task/SKILL.md`;
const OTHER_PROCESS_SKILL_FILE = `${PROCESS_SKILL_SOURCES_DIR}/deliver-pr/SKILL.md`;
const TRACKER_LEAK = LEAKS[3].line;

function writeSource(root, relativePath, lines) {
	const file = join(root, relativePath);
	mkdirSync(join(file, '..'), { recursive: true });
	writeFileSync(file, `${lines.join('\n')}\n`);
}

function linesReported(root, file) {
	return findingsIn(runTermCheck(root), file).map((finding) => finding.line);
}

function realScan(line) {
	const config = realConfig();
	return termCheck.scanText(line, FIXTURE_ROLE_FILE, termCheck.deriveTerms(realBinding(), config), config.allow);
}

describe('frontmatter', () => {
	test('should report a leak in the frontmatter description of a process skill and on the first line after it', () => {
		const root = createRepoCopy();
		writeSource(root, PROCESS_SKILL_FILE, ['---', 'name: task', `description: ${TRACKER_LEAK}`, '---', TRACKER_LEAK]);
		assert.ok(realScan(`description: ${TRACKER_LEAK}`).length > 0, 'the frontmatter line is not a leak on its own');
		assert.deepEqual([...new Set(linesReported(root, PROCESS_SKILL_FILE))], [3, 5]);
	});

	test('should not report a process skill frontmatter description that names the tracker only through a binding token', () => {
		const root = createRepoCopy();
		addCuratedTerm(root, TOKEN_KEY_TERM);
		writeSource(root, PROCESS_SKILL_FILE, [
			'---',
			'name: task',
			'description: Bootstrap pipeline for {{project:tracker.name}} tasks such as {{project:tracker.issue_prefix}}XXX.',
			'---',
			'Neutral process text.',
		]);
		assert.deepEqual(linesReported(root, PROCESS_SKILL_FILE), []);
	});

	test('should report a leak between two rules in the body of a process skill when the file has no frontmatter', () => {
		const root = createRepoCopy();
		writeSource(root, OTHER_PROCESS_SKILL_FILE, ['# Deliver', '', '---', TRACKER_LEAK, '---']);
		assert.deepEqual([...new Set(linesReported(root, OTHER_PROCESS_SKILL_FILE))], [4]);
	});

	test('should report a leak under an opening fence that is never closed when a process skill is scanned', () => {
		const root = createRepoCopy();
		writeSource(root, PROCESS_SKILL_FILE, ['---', `description: ${TRACKER_LEAK}`, 'Neutral process text.']);
		assert.deepEqual([...new Set(linesReported(root, PROCESS_SKILL_FILE))], [2]);
	});

	test('should report a leak inside a leading frontmatter block when the source is a role', () => {
		const root = createRepoCopy();
		writeSource(root, FIXTURE_ROLE_FILE, ['---', `description: ${TRACKER_LEAK}`, '---', '# Term fixture']);
		assert.deepEqual([...new Set(linesReported(root, FIXTURE_ROLE_FILE))], [2]);
	});
});

describe('allow entries suppress only what they name', () => {
	test('should not report pnpm harness:test when the harness prefix is allowed', () => {
		assert.deepEqual(realScan('Then run `pnpm harness:test` once.'), []);
	});

	test('should report a command that merely contains an allowed prefix when the command is a term', () => {
		assert.deepEqual(
			termCheck.scanText('Run pnpm harness:build --filter web now.', FIXTURE_ROLE_FILE, ['pnpm harness:build --filter web'], ['pnpm harness:']),
			[{ file: FIXTURE_ROLE_FILE, line: 1, term: 'pnpm harness:build --filter web' }],
		);
	});

	test('should report a binding command next to an allowed harness command when both are on one line', () => {
		const findings = realScan('Run `pnpm harness:test`, then `pnpm --filter backend test`.');
		assert.ok(findings.length > 0, 'the binding command was not reported');
		assert.deepEqual(
			findings.filter((finding) => !relates(finding.term, 'pnpm --filter backend test')),
			[],
		);
	});

	test('should report an environment path when it sits next to the allowed harness scripts directory', () => {
		const findings = realScan('Compare `scripts/harness/check.mjs` with `apps/web/e2e/domain/`.');
		assert.ok(
			findings.some((finding) => relates(finding.term, 'apps/web/e2e/domain/')),
			`the environment path was not reported: ${JSON.stringify(findings)}`,
		);
		assert.deepEqual(
			findings.filter((finding) => finding.term.includes('scripts/harness')),
			[],
		);
	});

	test('should not report the neutral progress-file placeholder but report a branch named with the tracker prefix', () => {
		assert.deepEqual(realScan('Name it `tests_{change}[_{issue-id}]_close.md`.'), []);
		assert.ok(realScan('Check out branch flux-2655-term-check first.').length > 0, 'the branch prefix was not reported');
	});

	test('should report the product-derived progress-file placeholder when the allow list carries no entry for it', () => {
		const config = realConfig();
		const branchPrefix = realBinding().tracker.branch_prefix;
		assert.deepEqual(
			config.allow.filter((entry) => entry.toLowerCase().includes(branchPrefix.toLowerCase())),
			[],
		);
		assert.ok(
			realScan('Name it `tests_{change}[_{flux-id}]_close.md`.').some((finding) => finding.term === branchPrefix),
			'the product-derived placeholder was not reported',
		);
	});

	test('should report the product name inside the old review skill name but not the renamed review skill', () => {
		assert.deepEqual(
			realScan(`Load \`${OLD_REVIEW_SKILL}\` before the review.`).map((finding) => finding.term),
			[SAMPLE_PRODUCT.name.toLowerCase()],
		);
		assert.deepEqual(realScan(`Load \`${REVIEW_SKILL}\` before the review.`), []);
		assert.deepEqual(
			realScan(`The ${SAMPLE_PRODUCT.name.toLowerCase()} receiver stores the events.`).map((finding) => finding.term),
			[SAMPLE_PRODUCT.name.toLowerCase()],
		);
	});
});

describe('generic environment words inside commands', () => {
	for (const spelling of ['--filter web', '--filter=web', '-F web']) {
		test(`should report ${spelling} when a line names the web package with that spelling`, () => {
			const findings = realScan(`Run pnpm ${spelling} exec vitest run now.`);
			assert.ok(
				findings.some((finding) => finding.term.includes(spelling)),
				`${spelling} not reported: ${JSON.stringify(findings)}`,
			);
		});
	}

	test('should not report the bare word web when a line names the environment outside a command', () => {
		assert.deepEqual(realScan('The web environment runs its unit tests first.'), []);
	});
});

describe('files of a process skill folder', () => {
	test('should list and report a non-markdown file of a process skill folder', () => {
		const root = createRepoCopy();
		const file = `${PROCESS_SKILL_SOURCES_DIR}/task/references/notes.txt`;
		writeSource(root, file, [LEAKS[2].line]);
		assert.ok(listScannedSources(root).includes(file), `${file} is not scanned`);
		assert.deepEqual([...new Set(linesReported(root, file))], [1]);
	});

	test('should not list a non-markdown file of a domain skill folder', () => {
		const root = createRepoCopy();
		const file = `${DOMAIN_SKILL_DIR}/notes.txt`;
		writeSource(root, file, [LEAKS[2].line]);
		assert.ok(!listScannedSources(root).includes(file), `${file} is scanned`);
	});

	test('should not list a role folder file that is not markdown', () => {
		const root = createRepoCopy();
		const file = `${ROLE_SOURCES_DIR}/notes.txt`;
		writeSource(root, file, [LEAKS[2].line]);
		assert.ok(!listScannedSources(root).includes(file), `${file} is scanned`);
	});
});

describe('role mode sources', () => {
	test('should list every role mode source when the sources are listed', () => {
		const sources = listScannedSources(REPO_ROOT);
		const modes = [
			'implementer/artifact',
			'implementer/contract',
			'test-writer/red',
			'test-writer/restore',
			'test-writer/close',
			'test-writer/fix',
			'review-core/delta',
		].map((mode) => `${MODE_SOURCES_DIR}/${mode}.md`);
		assert.deepEqual(
			modes.filter((path) => !sources.includes(path)),
			[],
		);
	});

	test('should report a leaked term with its file and line when a role mode source names it', () => {
		const root = createRepoCopy();
		const file = `${MODE_SOURCES_DIR}/test-writer/zz-fixture.md`;
		writeSource(root, file, ['## Fixture mode', '', 'Neutral process text.', LEAKS[3].line]);
		assert.ok(listScannedSources(root).includes(file), `${file} is not scanned`);
		assert.deepEqual([...new Set(linesReported(root, file))], [4]);
	});

	test('should not list a role mode folder file that is not markdown', () => {
		const root = createRepoCopy();
		const file = `${MODE_SOURCES_DIR}/test-writer/notes.txt`;
		writeSource(root, file, [LEAKS[2].line]);
		assert.ok(!listScannedSources(root).includes(file), `${file} is scanned`);
	});
});

describe('term-check config', () => {
	for (const { key, text } of [
		{ key: 'terms', text: 'terms: Next.js\n' },
		{ key: 'allow', text: 'allow:\n  - 3\n' },
		{ key: 'allow', text: 'allow:\n  nested: openspec/progress\n' },
	]) {
		test(`should reject the config naming "${key}" when ${key} is not a list of strings`, () => {
			assert.throws(() => termCheck.parseTermCheckConfig(text), new RegExp(`"${key}"`));
		});
	}

	test('should reject the config when its top level is not a mapping', () => {
		assert.throws(() => termCheck.parseTermCheckConfig('- Next.js\n'), /must be a mapping/);
	});

	test('should read empty lists when the config text is empty', () => {
		assert.deepEqual(termCheck.parseTermCheckConfig(''), { terms: [], allow: [] });
	});

	test('should name the config file when it is missing under the repository root', () => {
		assert.throws(() => termCheck.loadTermCheckConfig(tempDir('term-check-empty-')), new RegExp(TERM_CHECK_CONFIG_FILE));
	});
});

describe('finding order', () => {
	test('should report roles in name order, then process skills, with lines ascending, the same on every run', () => {
		const root = createRepoCopy();
		const firstRole = `${ROLE_SOURCES_DIR}/aa-term-fixture.md`;
		writeSource(root, firstRole, ['# First', TRACKER_LEAK]);
		writeSource(root, FIXTURE_ROLE_FILE, ['# Term fixture', LEAKS[0].line, 'Neutral process text.', TRACKER_LEAK]);
		appendLine(root, PROCESS_SKILL_FILE, TRACKER_LEAK);
		const fixtureFiles = [firstRole, FIXTURE_ROLE_FILE, PROCESS_SKILL_FILE];
		const first = runTermCheck(root).filter((finding) => fixtureFiles.includes(finding.file));
		assert.deepEqual([...new Set(first.map((finding) => finding.file))], fixtureFiles);
		for (const file of fixtureFiles) {
			const lines = first.filter((finding) => finding.file === file).map((finding) => finding.line);
			assert.deepEqual(
				lines,
				[...lines].sort((a, b) => a - b),
			);
		}
		const second = runTermCheck(root).filter((finding) => fixtureFiles.includes(finding.file));
		assert.deepEqual(second.map(formatTermFinding), first.map(formatTermFinding));
	});

	test('should report the longer term first on a line whatever the order of the term list', () => {
		const line = 'FLUX-1 under apps/web/x';
		const expected = [
			{ file: FIXTURE_ROLE_FILE, line: 1, term: 'apps/web/' },
			{ file: FIXTURE_ROLE_FILE, line: 1, term: 'FLUX-' },
		];
		assert.deepEqual(scanText(line, FIXTURE_ROLE_FILE, ['FLUX-', 'apps/web/'], []), expected);
		assert.deepEqual(scanText(line, FIXTURE_ROLE_FILE, ['apps/web/', 'FLUX-'], []), expected);
	});
});

const OLD_NAME_SWEEP_ROOTS = ['roles', 'modes', 'skills', 'skill-evals', 'scripts', 'hooks', 'docs', 'harness'];

function filesUnder(root, dir) {
	const absolute = join(root, dir);
	if (!existsSync(absolute)) return [];
	return readdirSync(absolute, { recursive: true })
		.map((entry) => `${dir}/${String(entry).replaceAll('\\', '/')}`)
		.filter((path) => statSync(join(root, path)).isFile());
}

function harnessSourcesNamingOldReviewSkill(root) {
	return OLD_NAME_SWEEP_ROOTS.flatMap((dir) => filesUnder(root, dir))
		.filter(
			(path) =>
				path.includes(OLD_REVIEW_SKILL) || readFileSync(join(root, path), 'utf8').includes(OLD_REVIEW_SKILL),
		)
		.sort();
}

describe('pull request review skill is named code-review-pr', () => {
	test('should report a role, skill, routine, cases file, harness script or harness doc when it names the old review skill', () => {
		const root = tempDir('term-check-old-name-');
		const naming = [
			`${ROLE_SOURCES_DIR}/reviewer.md`,
			`${PROCESS_SKILL_SOURCES_DIR}/create-pr/SKILL.md`,
			`${MODE_SOURCES_DIR}/review-core/delta.md`,
			'skill-evals/create-pr.yaml',
			'scripts/build.mjs',
			'scripts/zz.test.mjs',
			'docs/README.md',
		];
		for (const file of naming) writeSource(root, file, [`Load \`${OLD_REVIEW_SKILL}\` first.`]);
		const namedByPath = `skill-evals/${OLD_REVIEW_SKILL}.yaml`;
		writeSource(root, namedByPath, ['column: session']);
		naming.push(namedByPath);
		writeSource(root, 'openspec/changes/zz-change/tasks.md', [`Rename \`${OLD_REVIEW_SKILL}\`.`]);
		writeSource(root, 'openspec/progress/zz.md', [`Renamed \`${OLD_REVIEW_SKILL}\`.`]);
		writeSource(root, `.claude/skills/${OLD_REVIEW_SKILL}/SKILL.md`, [`name: ${OLD_REVIEW_SKILL}`]);
		writeSource(root, 'docs/other.md', [`Load \`${REVIEW_SKILL}\` first.`]);
		assert.deepEqual(harnessSourcesNamingOldReviewSkill(root), [...naming].sort());
	});

	test('should find code-review-pr as the only code-review skill folder when the package skill sources are listed', () => {
		const reviewSkillFolders = readdirSync(join(PACKAGE_ROOT, PROCESS_SKILL_SOURCES_DIR), { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && entry.name.startsWith('code-review-'))
			.map((entry) => entry.name);
		assert.deepEqual(reviewSkillFolders, [REVIEW_SKILL]);
	});

	test('should name the renamed skill in its folder, its frontmatter and its routing cases file when the sources are read', () => {
		const skillFile = `${PROCESS_SKILL_SOURCES_DIR}/${REVIEW_SKILL}/SKILL.md`;
		const casesFile = `skill-evals/${REVIEW_SKILL}.yaml`;
		assert.ok(PROCESS_SKILLS.includes(REVIEW_SKILL), `PROCESS_SKILLS lacks ${REVIEW_SKILL}: ${JSON.stringify(PROCESS_SKILLS)}`);
		assert.ok(existsSync(join(REPO_ROOT, skillFile)), `${skillFile} does not exist`);
		assert.match(readFileSync(join(REPO_ROOT, skillFile), 'utf8'), new RegExp(`^---\\nname: ${REVIEW_SKILL}\\n`));
		assert.ok(existsSync(join(REPO_ROOT, casesFile)), `${casesFile} does not exist`);
		assert.equal(parseYaml(readFileSync(join(REPO_ROOT, casesFile), 'utf8')).skill, REVIEW_SKILL);
	});

	test('should run the renamed skill from the pr-review routine when the routine is read', () => {
		const routineDoc = readFileSync(join(PACKAGE_ROOT, 'docs/README.md'), 'utf8');
		assert.ok(
			routineDoc.includes(`\`.claude/routines/pr-review.md\` checks out \`origin/main\` for the \`${REVIEW_SKILL}\` procedure`),
			'the pr-review routine does not run the code-review-pr skill',
		);
	});

	test('should generate the renamed skill and no folder of the old name when the manifest is built', () => {
		const paths = buildManifest(REPO_ROOT).files.map((file) => file.path);
		assert.deepEqual(
			[`.claude/skills/${REVIEW_SKILL}/SKILL.md`, `.codex/skills/${REVIEW_SKILL}/SKILL.md`].filter((path) => !paths.includes(path)),
			[],
		);
		assert.deepEqual(
			paths.filter((path) => path.includes(OLD_REVIEW_SKILL)),
			[],
		);
	});
});

const STALE_REVIEW_SKILL_FOLDERS = [`.claude/skills/${OLD_REVIEW_SKILL}`, `.codex/skills/${OLD_REVIEW_SKILL}`];
const RENAMED_REVIEW_SKILL_FILES = [`.claude/skills/${REVIEW_SKILL}/SKILL.md`, `.codex/skills/${REVIEW_SKILL}/SKILL.md`];

describe('regeneration retires the generated folders of the old review skill name', () => {
	test('should report each stale old-name skill file when a repo copy holds them before the build', () => {
		const root = createRunnableRepoCopy();
		for (const folder of STALE_REVIEW_SKILL_FOLDERS) writeSource(root, `${folder}/SKILL.md`, ['---', `name: ${OLD_REVIEW_SKILL}`, '---']);
		assert.deepEqual(
			checkManifest(root, buildManifest(root)).filter((problem) => problem.startsWith('stale:')),
			STALE_REVIEW_SKILL_FOLDERS.map((folder) => `stale: ${folder}/SKILL.md`),
		);
	});

	test('should remove both old-name skill folders and leave code-review-pr when a repo copy that holds them is regenerated', () => {
		const root = createRunnableRepoCopy();
		for (const folder of STALE_REVIEW_SKILL_FOLDERS) writeSource(root, `${folder}/SKILL.md`, ['---', `name: ${OLD_REVIEW_SKILL}`, '---']);
		const build = runNode(root, 'build');
		assert.equal(build.status, 0, `build failed: ${build.stderr}`);
		assert.deepEqual(
			STALE_REVIEW_SKILL_FOLDERS.filter((folder) => existsSync(join(root, folder))),
			[],
		);
		assert.deepEqual(
			RENAMED_REVIEW_SKILL_FILES.filter((file) => !existsSync(join(root, file))),
			[],
		);
		assert.deepEqual(checkManifest(root, buildManifest(root)), []);
		const check = runNode(root, 'check');
		const output = `${check.stdout}\n${check.stderr}`;
		assert.equal(check.status, 0, output);
		assert.doesNotMatch(output, /stale:/);
	});
});

describe('the renamed review skill is rendered as a process skill', () => {
	test('should list code-review-pr among the process skills and render its project tokens from the binding in every provider output', () => {
		assert.ok(PROCESS_SKILLS.includes(REVIEW_SKILL), `PROCESS_SKILLS lacks ${REVIEW_SKILL}`);
		const source = readFileSync(join(REPO_ROOT, PROCESS_SKILL_SOURCES_DIR, REVIEW_SKILL, 'SKILL.md'), 'utf8');
		assert.match(source, /\{\{project:product\.name\}\}/);
		assert.match(source, /\{\{project:ci\.forge_cli\}\}/);
		const binding = realBinding();
		const files = new Map(buildManifest(REPO_ROOT).files.map((file) => [file.path, file.content.toString('utf8')]));
		for (const path of RENAMED_REVIEW_SKILL_FILES) {
			const rendered = files.get(path);
			assert.ok(rendered !== undefined, `manifest has no file ${path}`);
			assert.ok(!rendered.includes('{{'), `${path} keeps an unresolved token`);
			assert.match(rendered, new RegExp(`^# Code Review \\(${binding.product.name} PR\\)$`, 'm'));
			assert.ok(rendered.includes(`\`${binding.ci.forge_cli} pr view <n>\``), `${path} does not render ci.forge_cli from the binding`);
			assert.equal(rendered, readFileSync(join(REPO_ROOT, path), 'utf8'));
		}
	});
});

const STACK_TERMS_DIR = join(PACKAGE_ROOT, 'fixtures', 'stack-terms');
const STACK_TERMS_NAME = 'synthetic.yaml';
const STACK_TERMS_FILE = join(STACK_TERMS_DIR, STACK_TERMS_NAME);
const STACK_TERMS_BINDING = join(PACKAGE_ROOT, 'fixtures', 'sample-project', PROJECT_BINDING_FILE);
const SYNTHETIC_FIXTURE_BINDINGS = ['sample-project', 'second-project'].map((name) => join(PACKAGE_ROOT, 'fixtures', name, PROJECT_BINDING_FILE));
const PROJECT_TERMS_FILE = 'harness/term-check.yaml';
const STACK_CORE_ENTRIES = CORE_ENTRIES;
const CORE_SKILL_NAME = 'openspec-to-linear';
const CORE_SKILL_TRACKER_TERM = 'linear';
const CORE_SKILL_SOURCE = `${PROCESS_SKILL_SOURCES_DIR}/openspec-propose/SKILL.md`;
const STACK_ROLE_SOURCE = `${ROLE_SOURCES_DIR}/leader.md`;
const STACK_ROLE_COMMAND = 'npm --prefix services/api test';
const STACK_HOOK_SOURCE = 'hooks/block-source-writes.sh';
const STACK_HOOK_COMMAND = 'npm --prefix services/api run test:integration';
const STACK_SCRIPT_SOURCE = 'scripts/burn-in.mjs';
const PRODUCT_TERM = 'Quillstack';
const PRODUCT_IDENTIFIER_LINE = "export const ZZ_PORT_VARIABLE = 'QUILLSTACK_ZZ_PORT';";
const CI_WORKFLOW_FILE = join(PACKAGE_ROOT, '.github', 'workflows', 'ci.yml');
const REMOVED_ACCEPTANCE_DIR = 'acceptance';

function stackTermsProject(extraTerms = []) {
	const root = tempDir('term-check-stack-project-');
	mkdirSync(join(root, 'harness'), { recursive: true });
	cpSync(STACK_TERMS_BINDING, join(root, PROJECT_BINDING_FILE));
	writeFileSync(join(root, PROJECT_TERMS_FILE), stringifyYaml({ terms: [...syntheticStackTerms(), ...extraTerms] }));
	return root;
}

function syntheticStackTerms() {
	return parseYaml(readFileSync(STACK_TERMS_FILE, 'utf8')).terms;
}

function syntheticFixtureValues() {
	return SYNTHETIC_FIXTURE_BINDINGS.map((file) => parseYaml(readFileSync(file, 'utf8'))).flatMap((binding) => [
		binding.product.name,
		binding.tracker.name,
		binding.tracker.issue_prefix,
		...binding.code.roots,
		...binding.environments.flatMap((environment) => [...environment.paths, environment.test_command]),
	]);
}

function stackTermsCore() {
	const root = tempDir('term-check-stack-core-');
	for (const entry of STACK_CORE_ENTRIES) {
		if (existsSync(join(PACKAGE_ROOT, entry))) cpSync(join(PACKAGE_ROOT, entry), join(root, entry), { recursive: true });
	}
	return root;
}

const runStackTermCheck = (projectRoot, coreRoot) => settle(() => termCheck.runTermCheck(projectRoot, coreRoot));

function appendedLineNumber(root, relativePath, line) {
	appendLine(root, relativePath, line);
	return readFileSync(join(root, relativePath), 'utf8').replace(/\n$/, '').split('\n').length;
}

describe("the synthetic fixtures' stack terms over the core", () => {
	test('should list in the synthetic stack terms every product, tracker, issue prefix, code root, environment path and test command of the synthetic fixtures', () => {
		const terms = syntheticStackTerms();
		assert.deepEqual(
			syntheticFixtureValues().filter((value) => !terms.includes(value)),
			[],
		);
	});

	test('should report nothing when the term check runs over all core text with the synthetic stack terms', () => {
		assert.deepEqual(runStackTermCheck(stackTermsProject(), PACKAGE_ROOT), []);
	});

	test('should not report the openspec-to-linear skill name in a core skill while reporting the tracker name next to it', () => {
		const core = stackTermsCore();
		const allowedLine = appendedLineNumber(core, CORE_SKILL_SOURCE, `Hand the change to the \`${CORE_SKILL_NAME}\` skill.`);
		const trackerLine = appendedLineNumber(core, CORE_SKILL_SOURCE, `Track the change in ${CORE_SKILL_TRACKER_TERM}.`);
		const findings = findingsIn(runStackTermCheck(stackTermsProject([CORE_SKILL_TRACKER_TERM]), core), CORE_SKILL_SOURCE);
		assert.deepEqual(
			{
				skillName: findings.filter((finding) => finding.line === allowedLine),
				tracker: findings.filter((finding) => finding.line === trackerLine).map((finding) => finding.term),
			},
			{ skillName: [], tracker: [CORE_SKILL_TRACKER_TERM] },
		);
	});

	test(`should report the file, the line and the term when a core role gains ${STACK_ROLE_COMMAND}`, () => {
		const core = stackTermsCore();
		const line = appendedLineNumber(core, STACK_ROLE_SOURCE, `Run \`${STACK_ROLE_COMMAND}\` once.`);
		const findings = findingsIn(runStackTermCheck(stackTermsProject(), core), STACK_ROLE_SOURCE);
		assert.ok(
			findings.map(formatTermFinding).includes(`${STACK_ROLE_SOURCE}:${line} ${STACK_ROLE_COMMAND}`),
			`no finding ${STACK_ROLE_SOURCE}:${line} ${STACK_ROLE_COMMAND} in ${JSON.stringify(findings)}`,
		);
	});

	test('should report the file, the line and the product term when a core script gains an upper-case identifier named after the product', () => {
		const core = stackTermsCore();
		const line = appendedLineNumber(core, STACK_SCRIPT_SOURCE, PRODUCT_IDENTIFIER_LINE);
		const findings = findingsIn(runStackTermCheck(stackTermsProject(), core), STACK_SCRIPT_SOURCE);
		assert.ok(
			findings.some((finding) => finding.line === line && finding.term.toLowerCase() === PRODUCT_TERM.toLowerCase()),
			`no finding ${STACK_SCRIPT_SOURCE}:${line} ${PRODUCT_TERM} in ${JSON.stringify(findings)}`,
		);
	});

	test('should name no synthetic fixture product in any core runtime source in any letter case', () => {
		const products = SYNTHETIC_FIXTURE_BINDINGS.map((file) => parseYaml(readFileSync(file, 'utf8')).product.name);
		assert.ok(products.includes(PRODUCT_TERM), `no synthetic fixture names the product ${PRODUCT_TERM}`);
		assert.deepEqual(
			products.filter((product) => !syntheticStackTerms().includes(product)),
			[],
		);
		const named = termCheck
			.listScannedSources(PACKAGE_ROOT)
			.flatMap((file) =>
				readFileSync(join(PACKAGE_ROOT, file), 'utf8')
					.split('\n')
					.flatMap((text, index) => products.filter((product) => text.toLowerCase().includes(product.toLowerCase())).map((product) => `${file}:${index + 1} ${product}`)),
			);
		assert.deepEqual(named, []);
	});

	test(`should report the file, the line and the term when a core hook gains ${STACK_HOOK_COMMAND}`, () => {
		const core = stackTermsCore();
		const line = appendedLineNumber(core, STACK_HOOK_SOURCE, `echo "${STACK_HOOK_COMMAND} -- tests/integration/a.test.ts"`);
		const findings = findingsIn(runStackTermCheck(stackTermsProject(), core), STACK_HOOK_SOURCE);
		assert.ok(
			findings.map(formatTermFinding).includes(`${STACK_HOOK_SOURCE}:${line} ${STACK_HOOK_COMMAND}`),
			`no finding ${STACK_HOOK_SOURCE}:${line} ${STACK_HOOK_COMMAND} in ${JSON.stringify(findings)}`,
		);
	});
});

const PROJECT_DECLARED_PATH = 'docs/zz-harness/';
const PROJECT_DECLARED_PATH_LINE = `Read the harness notes under \`${PROJECT_DECLARED_PATH}\` first.`;

function projectWithDeclaredPath(allow) {
	const root = stackTermsProject();
	const binding = parseYaml(readFileSync(join(root, PROJECT_BINDING_FILE), 'utf8'));
	binding.environments[0].paths = [...binding.environments[0].paths, PROJECT_DECLARED_PATH];
	writeFileSync(join(root, PROJECT_BINDING_FILE), stringifyYaml(binding, { lineWidth: 0 }));
	writeFileSync(join(root, PROJECT_TERMS_FILE), stringifyYaml({ terms: syntheticStackTerms(), allow }));
	return root;
}

describe('the project term-check allow list', () => {
	test('should report a binding path the project declares when the project allow list does not name it', () => {
		const core = stackTermsCore();
		const line = appendedLineNumber(core, STACK_ROLE_SOURCE, PROJECT_DECLARED_PATH_LINE);
		const findings = findingsIn(runStackTermCheck(projectWithDeclaredPath([]), core), STACK_ROLE_SOURCE);
		assert.deepEqual(
			findings.filter((finding) => finding.line === line).map((finding) => finding.term),
			[PROJECT_DECLARED_PATH],
		);
	});

	test('should not report a binding path the project declares when the project allow list names it', () => {
		const core = stackTermsCore();
		const line = appendedLineNumber(core, STACK_ROLE_SOURCE, PROJECT_DECLARED_PATH_LINE);
		const findings = findingsIn(runStackTermCheck(projectWithDeclaredPath([PROJECT_DECLARED_PATH]), core), STACK_ROLE_SOURCE);
		assert.deepEqual(
			findings.filter((finding) => finding.line === line),
			[],
		);
	});

	test('should still report a project term on the same line as a path the project allow list names', () => {
		const core = stackTermsCore();
		const line = appendedLineNumber(core, STACK_ROLE_SOURCE, `${PROJECT_DECLARED_PATH_LINE} Then run \`${STACK_ROLE_COMMAND}\` once.`);
		const findings = findingsIn(runStackTermCheck(projectWithDeclaredPath([PROJECT_DECLARED_PATH]), core), STACK_ROLE_SOURCE);
		assert.deepEqual(
			findings.filter((finding) => finding.line === line).map((finding) => finding.term),
			[STACK_ROLE_COMMAND],
		);
	});

	test('should not report a binding path the project allow list names when the project term-check config declares allow but no terms', () => {
		const core = stackTermsCore();
		const line = appendedLineNumber(core, STACK_ROLE_SOURCE, PROJECT_DECLARED_PATH_LINE);
		const project = projectWithDeclaredPath([]);
		writeFileSync(join(project, PROJECT_TERMS_FILE), stringifyYaml({ allow: [PROJECT_DECLARED_PATH] }));
		const findings = findingsIn(runStackTermCheck(project, core), STACK_ROLE_SOURCE);
		assert.deepEqual(
			findings.filter((finding) => finding.line === line),
			[],
		);
	});
});

describe('the package holds no project-specific acceptance', () => {
	test('should keep the synthetic stack terms as the only stack-terms list of the fixtures', () => {
		assert.deepEqual(readdirSync(STACK_TERMS_DIR).sort(), [STACK_TERMS_NAME]);
	});

	test('should hold no acceptance folder in the package', () => {
		assert.equal(existsSync(join(PACKAGE_ROOT, REMOVED_ACCEPTANCE_DIR)), false, `${REMOVED_ACCEPTANCE_DIR}/ still exists`);
	});

	test('should run no acceptance job in CI and run the CI term check with the synthetic stack terms', () => {
		const text = readFileSync(CI_WORKFLOW_FILE, 'utf8');
		const workflow = parseYaml(text);
		const needs = Object.values(workflow.jobs).flatMap((job) => [job.needs ?? []].flat());
		assert.deepEqual(
			{
				acceptanceJob: Object.keys(workflow.jobs).filter((id) => id.includes(REMOVED_ACCEPTANCE_DIR)),
				acceptanceNeeds: needs.filter((id) => id.includes(REMOVED_ACCEPTANCE_DIR)),
				acceptancePath: text.includes(`${REMOVED_ACCEPTANCE_DIR}/`),
				stackTermsFiles: [...new Set(text.match(/fixtures\/stack-terms\/[\w.-]+/g) ?? [])],
			},
			{ acceptanceJob: [], acceptanceNeeds: [], acceptancePath: false, stackTermsFiles: [`fixtures/stack-terms/${STACK_TERMS_NAME}`] },
		);
	});
});
