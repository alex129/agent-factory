import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, test } from 'node:test';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { buildManifest, PROCESS_SKILLS, writeManifest } from './build/index.ts';
import { findGenericTextProblems, findSkillDescriptionProblems, projectTermsOf, toolchainTermsOf } from './check/run-checks.ts';
import { configureSecurityReview, FIXTURE_DIR, PACKAGE_DIR } from './fixture-project.mjs';
import { loadProjectBinding } from './project-binding.ts';

const DESCRIPTION_ROWS = [
	{ name: 'a plain description without a hash', block: 'description: Use when a hook rejects a run and nothing is lost', truncated: false },
	{ name: 'a double-quoted description', block: 'description: "Notes in the #releases channel"', truncated: false },
	{ name: 'a single-quoted description', block: "description: 'Notes in the #releases channel'", truncated: false },
	{ name: 'a folded block scalar', block: 'description: >\n  Notes in the #releases channel', truncated: false },
	{ name: 'a literal block scalar', block: 'description: |\n  Notes in the #releases channel', truncated: false },
	{ name: 'a space and hash on a plain continuation line', block: 'description: Notes in the\n  releases channel #releases here', truncated: true },
	{ name: 'a space and hash on the first plain line', block: 'description: Notes in the #releases channel', truncated: true },
	{ name: 'a hash after a letter', block: 'description: C# skill for builds', truncated: false },
	{ name: 'a hash inside a word', block: 'description: Handles a#b tokens', truncated: false },
	{
		name: 'a nested metadata description with a space and hash',
		block: 'description: Plain text\nmetadata:\n  description: Notes in the #releases channel',
		truncated: false,
	},
	{ name: 'a hash in a later top-level key', block: 'description: Plain text\nother: value #comment', truncated: false },
	{ name: 'a full-line comment indented under a plain description', block: 'description: Use when x\n  # note', truncated: false },
	{ name: 'a quoted scalar after a tag', block: 'description: !!str "a #b"', truncated: false },
	{ name: 'a quoted scalar after an anchor', block: 'description: &d "a #b"', truncated: false },
	{ name: 'a plain scalar after a tag with a space and hash', block: 'description: !!str a #b', truncated: true },
];

function problemsForFrontmatter(name, block) {
	const dir = mkdtempSync(join(tmpdir(), 'check-row-'));
	try {
		mkdirSync(join(dir, name));
		writeFileSync(join(dir, name, 'SKILL.md'), `---\nname: ${name}\n${block}\n---\n\n# ${name}\n`);
		return findSkillDescriptionProblems(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

describe('findSkillDescriptionProblems description shapes', () => {
	for (const row of DESCRIPTION_ROWS) {
		test(`should ${row.truncated ? 'report one problem naming the skill' : 'report no problem'} when the frontmatter holds ${row.name}`, () => {
			const problems = problemsForFrontmatter('row-skill', row.block);

			if (row.truncated) {
				assert.equal(problems.length, 1, JSON.stringify(problems));
				assert.match(problems[0], /^row-skill\/SKILL\.md: /);
				assert.match(problems[0], / #/);
			} else {
				assert.deepEqual(problems, []);
			}
		});
	}
});

const CHECK_SCRIPT = fileURLToPath(new URL('./check.ts', import.meta.url));

describe('check.mjs module', () => {
	test('should print nothing and exit 0 when the module is only imported', () => {
		const result = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(CHECK_SCRIPT).href)});`], {
			encoding: 'utf8',
		});

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, '');
		assert.equal(result.stderr, '');
	});
});

function checkFixture() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'check-cli-')));
	cpSync(join(FIXTURE_DIR, 'harness'), join(root, 'harness'), { recursive: true });
	cpSync(join(FIXTURE_DIR, '.agents', 'skills'), join(root, '.agents', 'skills'), { recursive: true });
	cpSync(join(FIXTURE_DIR, '.gitignore'), join(root, '.gitignore'));
	cpSync(join(FIXTURE_DIR, '.gitattributes'), join(root, '.gitattributes'));
	cpSync(PACKAGE_DIR, join(root, 'agent-factory'), { recursive: true, filter: (source) => !source.includes('node_modules') });
	symlinkSync(join(PACKAGE_DIR, 'node_modules'), join(root, 'agent-factory', 'node_modules'));
	return root;
}

function firstSkillName(root) {
	return readdirSync(join(root, '.agents', 'skills'), { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && existsSync(join(root, '.agents', 'skills', entry.name, 'SKILL.md')))
		.map((entry) => entry.name)
		.sort()[0];
}

function truncateDescription(root, name) {
	const file = join(root, '.agents', 'skills', name, 'SKILL.md');
	const text = readFileSync(file, 'utf8');
	const truncated = text.replace(/^description:.*(?:\n[ \t].*)*/m, 'description: Use when a run #1 loses the rest');
	assert.notEqual(truncated, text, `${name}: no description line to replace`);
	writeFileSync(file, truncated);
}

function runFixtureCheck(root) {
	writeManifest(root, buildManifest(root));
	return spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'check.ts')], { encoding: 'utf8', cwd: root });
}

describe('harness:check command line', () => {
	test('should exit 0 when the generated files match and no skill description is truncated', () => {
		const root = checkFixture();
		try {
			const result = runFixtureCheck(root);

			assert.equal(result.status, 0, result.stderr);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should exit 1 naming the skill when its description is an unquoted plain scalar containing " #" and nothing drifts', () => {
		const root = checkFixture();
		try {
			const name = firstSkillName(root);
			truncateDescription(root, name);

			const result = runFixtureCheck(root);

			assert.equal(result.status, 1, result.stdout);
			assert.ok(result.stderr.includes(`${name}/SKILL.md`), result.stderr);
			assert.doesNotMatch(result.stderr, /drift/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should exit 1 naming the missing key, the core file and the fix before any build error when the binding lacks an unguarded key the core uses', () => {
		const root = checkFixture();
		try {
			const bindingFile = join(root, 'harness', 'project.yaml');
			const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
			delete binding.ci.forge_cli;
			writeFileSync(bindingFile, stringifyYaml(binding));

			const result = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'check.ts')], { encoding: 'utf8', cwd: root });

			assert.equal(result.status, 1, result.stdout);
			assert.ok(result.stderr.includes('ci.forge_cli'), result.stderr);
			assert.match(result.stderr, /roles\/orchestrator\.md/);
			assert.ok(result.stderr.includes('add `ci.forge_cli` to harness/project.yaml'), result.stderr);
			assert.doesNotMatch(result.stderr, /unknown project key/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should print the generic-text ok line when no role or process skill names a project term', () => {
		const root = checkFixture();
		try {
			const result = runFixtureCheck(root);

			assert.equal(result.status, 0, result.stderr);
			assert.match(
				result.stdout,
				/harness:check ok -> no generic text under agent-factory\/roles\/, the process skills or agent-factory\/providers\/ names a project term, and none under agent-factory\/roles\/ names a toolchain term/,
			);
			assert.match(result.stdout, /and none of them names a test kind term/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should name the test kind term in the heading and advise the test kinds of the project when a role body names them as fixed', () => {
		const root = checkFixture();
		try {
			const role = join(root, 'agent-factory', 'roles', 'reviewer.md');
			writeFileSync(role, `${readFileSync(role, 'utf8')}\nRun the integration/e2e files.\n`);

			const result = runFixtureCheck(root);

			assert.equal(result.status, 1, result.stdout);
			assert.match(result.stderr, /harness:check found .*or the test kind term/);
			assert.match(result.stderr, /names test kind term "integration\/e2e"/);
			assert.match(result.stderr, /project or toolchain value with a `\{\{project:<key>\}\}` token/);
			assert.match(result.stderr, /test kind term with the project's test kinds \(the `test-kinds` table\)/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should exit 1 listing the role line when a role body names the product name of the binding and nothing else fails', () => {
		const root = checkFixture();
		try {
			const productName = loadProjectBinding(root).product.name;
			const role = join(root, 'agent-factory', 'roles', 'reviewer.md');
			const lines = `${readFileSync(role, 'utf8').replace(/\s+$/, '')}\n\nRun the ${productName} suite.\n`;
			writeFileSync(role, lines);
			const lineNumber = lines.split('\n').length - 1;

			const result = runFixtureCheck(root);

			assert.equal(result.status, 1, result.stdout);
			assert.ok(result.stderr.includes(`  - agent-factory/roles/reviewer.md:${lineNumber}: names project term "${productName}"`), result.stderr);
			assert.doesNotMatch(result.stderr, /drift/);
			assert.match(result.stdout, /no skill description under \.agents\/skills\/ is truncated/);
			assert.doesNotMatch(result.stdout, /no generic text under/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should exit 1 listing the role line when a role body names a package typecheck command of the binding toolchain and nothing drifts', () => {
		const root = checkFixture();
		try {
			const packageManager = loadProjectBinding(root).toolchain.package_manager;
			const role = join(root, 'agent-factory', 'roles', 'reviewer.md');
			const lines = `${readFileSync(role, 'utf8').replace(/\s+$/, '')}\n\nRun ${packageManager} --filter <pkg> ts-check first.\n`;
			writeFileSync(role, lines);
			const lineNumber = lines.split('\n').length - 1;

			const result = runFixtureCheck(root);

			assert.equal(result.status, 1, result.stdout);
			assert.match(result.stderr, new RegExp(`  - agent-factory/roles/reviewer\\.md:${lineNumber}: names \\w+ term "${packageManager}"`));
			assert.doesNotMatch(result.stderr, /drift/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

const SECURITY_SKILL = 'security-review';
const SECURITY_TEMPLATE = join(PACKAGE_DIR, 'templates', SECURITY_SKILL, 'SKILL.md');
const NOTICE_PREFIX = 'harness:check notice -> ';
const UNREGISTERED_PROBLEM = 'backend: security_review is true but no security-review skill is registered';
const MISSING_FILE_PROBLEM = 'backend: security_review is true but .agents/skills/security-review/SKILL.md does not exist';

function runSecurityCheck({ review = true, inRoleSkills = false, inEnvironmentSkills = false, withSkillFile = false } = {}) {
	const root = checkFixture();
	try {
		if (withSkillFile) cpSync(SECURITY_TEMPLATE, join(root, '.agents', 'skills', SECURITY_SKILL, 'SKILL.md'));
		configureSecurityReview(root, { review, inRoleSkills, inEnvironmentSkills });
		return runFixtureCheck(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function noticesOf(result) {
	return result.stdout.split('\n').filter((line) => line.startsWith(NOTICE_PREFIX));
}

describe('harness:check security review skill', () => {
	test('should exit 1 naming the environment and the fix when the review is on and the skill is registered in neither place', () => {
		const result = runSecurityCheck();

		assert.equal(result.status, 1, result.stdout);
		assert.ok(result.stderr.includes(UNREGISTERED_PROBLEM), result.stderr);
		assert.ok(result.stderr.includes('.agents/skills/security-review/SKILL.md'), result.stderr);
		assert.ok(result.stderr.includes('.agent-factory/core/templates/security-review/SKILL.md'), result.stderr);
		assert.ok(result.stderr.includes('role_skills.reviewer-security'), result.stderr);
		assert.ok(result.stderr.includes('security_review: false'), result.stderr);
		assert.ok(result.stderr.includes('Fix it by hand: create `.agents/skills/security-review/SKILL.md`'), result.stderr);
		assert.doesNotMatch(result.stderr, /\/setup/);
		assert.match(result.stderr, /rename/);
		assert.match(result.stderr, /run the build/);
	});

	test('should exit 0 with a notice naming the environment skills when the skill is registered only in role_skills', () => {
		const result = runSecurityCheck({ inRoleSkills: true, withSkillFile: true });

		assert.equal(result.status, 0, result.stderr);
		const notices = noticesOf(result);
		assert.equal(notices.length, 1, result.stdout);
		assert.match(notices[0], /backend/);
		assert.match(notices[0], /not listed in [^;]*`skills`/);
		assert.doesNotMatch(notices[0], /not listed in role_skills/);
	});

	test('should exit 0 with a notice naming role_skills when the skill is registered only in the environment skills', () => {
		const result = runSecurityCheck({ inEnvironmentSkills: true, withSkillFile: true });

		assert.equal(result.status, 0, result.stderr);
		const notices = noticesOf(result);
		assert.equal(notices.length, 1, result.stdout);
		assert.match(notices[0], /backend/);
		assert.match(notices[0], /not listed in role_skills\.reviewer-security/);
	});

	test('should exit 1 with the missing file line when the environment lists the skill and its file does not exist', () => {
		const result = runSecurityCheck({ inEnvironmentSkills: true });

		assert.equal(result.status, 1, result.stdout);
		assert.ok(result.stderr.includes(MISSING_FILE_PROBLEM), result.stderr);
		assert.ok(result.stderr.includes('.agent-factory/core/templates/security-review/SKILL.md'), result.stderr);
	});

	for (const [places, inEnvironmentSkills] of [
		['only role_skills', false],
		['both places', true],
	]) {
		test(`should exit 1 with the missing file line and the fix when ${places} list the skill and its file does not exist`, () => {
			const result = runSecurityCheck({ inRoleSkills: true, inEnvironmentSkills });

			assert.equal(result.status, 1, result.stdout);
			assert.ok(result.stderr.includes(MISSING_FILE_PROBLEM), result.stderr);
			assert.ok(result.stderr.includes('.agent-factory/core/templates/security-review/SKILL.md'), result.stderr);
			assert.doesNotMatch(result.stderr, /drift/);
		});
	}

	test('should exit 1 with the missing file line and the fix when a batch also lists the skill and its file does not exist', () => {
		const root = checkFixture();
		try {
			configureSecurityReview(root, { review: true, inRoleSkills: true });
			const bindingFile = join(root, 'harness', 'project.yaml');
			const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
			binding.role_skills.developer.push(SECURITY_SKILL);
			binding.role_batch_skills.developer = { artifact: [SECURITY_SKILL] };
			writeFileSync(bindingFile, stringifyYaml(binding));

			const result = runFixtureCheck(root);

			assert.equal(result.status, 1, result.stdout);
			assert.ok(result.stderr.includes(MISSING_FILE_PROBLEM), result.stderr);
			assert.ok(result.stderr.includes('.agent-factory/core/templates/security-review/SKILL.md'), result.stderr);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should exit 1 with the drift and the missing file line when the skill file is deleted after the build', () => {
		const root = checkFixture();
		try {
			const skillDir = join(root, '.agents', 'skills', SECURITY_SKILL);
			cpSync(SECURITY_TEMPLATE, join(skillDir, 'SKILL.md'));
			configureSecurityReview(root, { review: true, inRoleSkills: true, inEnvironmentSkills: true });
			writeManifest(root, buildManifest(root));
			rmSync(skillDir, { recursive: true });

			const result = spawnSync(process.execPath, [join(root, 'agent-factory', 'scripts', 'check.ts')], { encoding: 'utf8', cwd: root });

			assert.equal(result.status, 1, result.stdout);
			assert.match(result.stderr, /drift/);
			assert.ok(result.stderr.includes(MISSING_FILE_PROBLEM), result.stderr);
			assert.ok(result.stderr.includes('.agent-factory/core/templates/security-review/SKILL.md'), result.stderr);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should fail the build when role_skills lists the skill with no file and no environment has the review on', () => {
		assert.throws(() => runSecurityCheck({ review: false, inRoleSkills: true }), /registers skill "security-review" but/);
	});

	test('should fail the build when role_skills lists another skill with no file and the review is on', () => {
		const root = checkFixture();
		try {
			configureSecurityReview(root, { review: true, inRoleSkills: true, inEnvironmentSkills: true });
			const bindingFile = join(root, 'harness', 'project.yaml');
			const binding = parseYaml(readFileSync(bindingFile, 'utf8'));
			binding.role_skills['reviewer-security'].push('no-such-skill');
			writeFileSync(bindingFile, stringifyYaml(binding));

			assert.throws(() => buildManifest(root), /registers skill "no-such-skill" but/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('should exit 0 with no notice when the skill from the template is registered in both places', () => {
		const result = runSecurityCheck({ inRoleSkills: true, inEnvironmentSkills: true, withSkillFile: true });

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(noticesOf(result), []);
	});

	test('should exit 0 with no notice when the review is off and there is no skill', () => {
		const result = runSecurityCheck({ review: false });

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(noticesOf(result), []);
	});
});

const ORBIT_BINDING = {
	product: { name: 'Orbitra' },
	tracker: { issue_prefix: 'ORB-', name: 'Skyboard' },
	toolchain: { package_manager: 'yarn', unit_test_runner: 'jest' },
	environments: [
		{ id: 'api', paths: ['services/api/'], docs: { path: 'handbook/api/' } },
		{ id: 'console', paths: ['clients/console/', 'libs/kit/'], docs: { path: 'handbook/console/' } },
	],
};

const TOOLCHAIN_TERM_PROBLEM = /^(?<file>.+):(?<line>\d+): names \w+ term "(?<term>[^"]+)"$/;

function toolchainProblemOf(problem) {
	const match = TOOLCHAIN_TERM_PROBLEM.exec(problem);
	return match === null ? problem : `${match.groups.file}:${match.groups.line} ${match.groups.term}`;
}

function toolchainProblemsOf(files) {
	const problems = genericTextProblemsOf(files);
	return Array.isArray(problems) ? problems.map(toolchainProblemOf) : problems;
}

const PROCESS_SKILL = PROCESS_SKILLS[0];
const DOMAIN_SKILL = 'orbit-domain-fixture';

function outcomeOf(run) {
	try {
		const value = run();
		return Array.isArray(value) ? [...value].sort() : value;
	} catch (error) {
		return error;
	}
}

function withRepoTree(files, run) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'check-generic-')));
	try {
		for (const [relativePath, content] of Object.entries(files)) {
			mkdirSync(dirname(join(root, relativePath)), { recursive: true });
			writeFileSync(join(root, relativePath), content);
		}
		return run(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function genericTextProblemsOf(files) {
	return withRepoTree(files, (root) => outcomeOf(() => findGenericTextProblems(root, ORBIT_BINDING)));
}

describe('projectTermsOf', () => {
	test('should return the product name, issue prefix, tracker name, environment paths and docs paths of the binding passed in when called', () => {
		const terms = outcomeOf(() => projectTermsOf(ORBIT_BINDING));

		assert.deepEqual(terms, ['ORB-', 'Orbitra', 'Skyboard', 'clients/console/', 'handbook/api/', 'handbook/console/', 'libs/kit/', 'services/api/']);
	});

	test('should return each term once when two environments share a path and a docs path', () => {
		const binding = {
			product: { name: 'Orbitra' },
			tracker: { issue_prefix: 'ORB-', name: 'Skyboard' },
			environments: [
				{ id: 'api', paths: ['services/api/', 'libs/kit/'], docs: { path: 'handbook/' } },
				{ id: 'console', paths: ['libs/kit/'], docs: { path: 'handbook/' } },
			],
		};

		const terms = outcomeOf(() => projectTermsOf(binding));

		assert.deepEqual(terms, ['ORB-', 'Orbitra', 'Skyboard', 'handbook/', 'libs/kit/', 'services/api/']);
	});
});

describe('projectTermsOf with a root environment', () => {
	for (const rootPath of ['./', '.']) {
		test(`should leave "${rootPath}" out of the terms and keep the others when the environment path is the root`, () => {
			const terms = outcomeOf(() => projectTermsOf(layoutBinding([rootPath], 'handbook/')));

			assert.deepEqual(terms, ['ORB-', 'Orbitra', 'Skyboard', 'handbook/']);
		});
	}

	test('should leave the root out and keep the other paths when an environment lists the root and a folder', () => {
		const terms = outcomeOf(() => projectTermsOf(layoutBinding(['./', 'backend/'], 'handbook/')));

		assert.deepEqual(terms, ['ORB-', 'Orbitra', 'Skyboard', 'backend/', 'handbook/']);
	});
});

describe('findGenericTextProblems', () => {
	test('should report the words when a role text names two test kinds as every project has them', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/verifier.md': '# Verifier\n\nRun the integration/e2e files.\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/verifier.md:3: names test kind term "integration/e2e"']);
	});

	test('should report the role source line when a role body names the issue prefix', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/verifier.md': '# Verifier\n\nClose the issue ORB-12 after the run.\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/verifier.md:3: names project term "ORB-"']);
	});

	test('should report the role source line when a role body names the tracker name', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/orchestrator.md': '# Orchestrator\n\nMove the issue on Skyboard after the run.\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/orchestrator.md:3: names project term "Skyboard"']);
	});

	test('should report the provider yaml line when a provider file names the tracker name', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/providers/tracker.yaml': 'kind: tracker\ntitle: Skyboard adapter\n',
		});

		assert.deepEqual(problems, ['agent-factory/providers/tracker.yaml:2: names project term "Skyboard"']);
	});

	test('should report no problem when a provider yaml line names a toolchain term', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/providers/tracker.yaml': 'kind: tracker\ninstall: yarn add adapter\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report the mode source line when a mode file names an environment path', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/modes/orchestrator/steps/plan.md': '## Plan\n\nRead services/api/ first.\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/modes/orchestrator/steps/plan.md:3: names project term "services/api/"']);
	});

	test('should report the process skill line when a process skill file names a docs path', () => {
		const problems = genericTextProblemsOf({
			[`agent-factory/skills/${PROCESS_SKILL}/SKILL.md`]: '---\nname: process\n---\n\nSee handbook/console/ for rules.\n',
		});

		assert.deepEqual(problems, [`agent-factory/skills/${PROCESS_SKILL}/SKILL.md:5: names project term "handbook/console/"`]);
	});

	test('should report a nested process skill file line when it names an environment path', () => {
		const problems = genericTextProblemsOf({
			[`agent-factory/skills/${PROCESS_SKILL}/references/steps.md`]: 'Step one.\nBuild libs/kit/ first.\n',
		});

		assert.deepEqual(problems, [`agent-factory/skills/${PROCESS_SKILL}/references/steps.md:2: names project term "libs/kit/"`]);
	});

	test('should report the role line naming the path term when a role body names an environment path without its trailing slash', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/verifier.md': 'Run npm --prefix services/api test.\n',
		});

		assert.ok(Array.isArray(problems), String(problems));
		assert.equal(problems.length, 1, JSON.stringify(problems));
		assert.match(problems[0], /^agent-factory\/roles\/verifier\.md:1: names project term "services\/api\/?"$/);
	});

	test('should report the role line naming the docs term when a role body names a docs path without its trailing slash', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/verifier.md': 'Plain line.\nRead handbook/api before the run.\n',
		});

		assert.ok(Array.isArray(problems), String(problems));
		assert.equal(problems.length, 1, JSON.stringify(problems));
		assert.match(problems[0], /^agent-factory\/roles\/verifier\.md:2: names project term "handbook\/api\/?"$/);
	});

	test('should report no problem when a role body names a slashless environment path followed by a hyphen or a letter', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/verifier.md': 'Deploy services/api-gateway and services/apiary.\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report no problem when a role body names a slashless environment or docs path followed by a digit or an underscore', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/verifier.md': 'Deploy services/api2 first.\nRead handbook/api_v2 before the run.\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report the product name when a role body names it in another letter case', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/orchestrator.md': 'You lead the ORBITRA pipeline.\nEvery orbitra run ends with a report.\n',
		});

		assert.deepEqual(problems, [
			'agent-factory/roles/orchestrator.md:1: names project term "Orbitra"',
			'agent-factory/roles/orchestrator.md:2: names project term "Orbitra"',
		]);
	});

	test('should report one problem per occurrence when several generic files name project terms', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/developer.md': 'Edit clients/console/ only.\n',
			'agent-factory/roles/modes/developer/cycle.md': 'Plain line.\nRun the Orbitra suite.\n',
			[`agent-factory/skills/${PROCESS_SKILL}/SKILL.md`]: 'Open ORB-1.\n',
		});

		assert.deepEqual(problems, [
			'agent-factory/roles/developer.md:1: names project term "clients/console/"',
			'agent-factory/roles/modes/developer/cycle.md:2: names project term "Orbitra"',
			`agent-factory/skills/${PROCESS_SKILL}/SKILL.md:1: names project term "ORB-"`,
		]);
	});

	test('should report no problem when the project terms appear only in the binding, the instructions, the rules and a domain skill', () => {
		assert.ok(!PROCESS_SKILLS.includes(DOMAIN_SKILL));

		const problems = genericTextProblemsOf({
			'harness/project.yaml': 'product:\n  name: Orbitra\ntracker:\n  issue_prefix: ORB-\n',
			'harness/instructions.md': 'Orbitra monorepo: services/api/ and clients/console/.\n',
			'harness/rules/api.md': 'Rules for services/api/ (see handbook/api/).\n',
			[`.agents/skills/${DOMAIN_SKILL}/SKILL.md`]: '---\nname: domain\n---\n\nOrbitra entities live in services/api/; track them as ORB-.\n',
			'agent-factory/roles/reviewer.md': '# Reviewer\n\nRead the conventions doc of each environment.\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report no problem when no generic file names a project term', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/orchestrator.md': '# Orchestrator\n\nRun {{project:tracker.issue_prefix}}<n> through the pipeline.\n',
			'agent-factory/roles/modes/orchestrator/steps/plan.md': 'Name the environment paths with a token.\n',
			[`agent-factory/skills/${PROCESS_SKILL}/SKILL.md`]: '---\nname: process\n---\n\nA generic step.\n',
		});

		assert.deepEqual(problems, []);
	});
});

describe('toolchainTermsOf', () => {
	test('should return the package manager and the unit test runner of the binding passed in when called', () => {
		const terms = outcomeOf(() => toolchainTermsOf(ORBIT_BINDING));

		assert.deepEqual(terms, ['jest', 'yarn']);
	});

	test('should return the toolchain of another binding when the binding names another package manager and runner', () => {
		const binding = { ...ORBIT_BINDING, toolchain: { package_manager: 'bun', unit_test_runner: 'mocha' } };

		const terms = outcomeOf(() => toolchainTermsOf(binding));

		assert.deepEqual(terms, ['bun', 'mocha']);
	});
});

describe('findGenericTextProblems toolchain terms', () => {
	test('should report the role source line naming the package manager when a role body names a package typecheck command', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/developer.md': '# Developer\n\nRun yarn --filter <pkg> ts-check before done.\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/developer.md:3 yarn']);
	});

	test('should report the mode source line naming the unit test runner when a mode file names a runner run line', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/modes/developer/cycle.md': '## Contract\n\nPlain line.\nYou run no jest run over a test file.\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/modes/developer/cycle.md:4 jest']);
	});

	test('should report one problem per toolchain term when a role line names both the package manager and the unit test runner', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/developer.md': 'Run yarn exec jest run <file> once.\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/developer.md:1 jest', 'agent-factory/roles/developer.md:1 yarn']);
	});

	test('should report the toolchain term in the existing problem format when a role body names it', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/verifier.md': 'Run yarn harness:test.\n',
		});

		assert.ok(Array.isArray(problems), String(problems));
		assert.equal(problems.length, 1, JSON.stringify(problems));
		assert.match(problems[0], /^agent-factory\/roles\/verifier\.md:1: names \w+ term "yarn"$/);
	});

	test('should report no problem when a process skill names the package manager and the unit test runner', () => {
		const problems = toolchainProblemsOf({
			[`agent-factory/skills/${PROCESS_SKILL}/SKILL.md`]: '---\nname: process\n---\n\nRun yarn harness:test and jest run.\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report the project term and the toolchain term each with its own kind when one role line names both', () => {
		const problems = genericTextProblemsOf({
			'agent-factory/roles/orchestrator.md': 'Run the Orbitra suite with jest.\n',
		});

		assert.deepEqual(problems, [
			'agent-factory/roles/orchestrator.md:1: names project term "Orbitra"',
			'agent-factory/roles/orchestrator.md:1: names toolchain term "jest"',
		]);
	});

	test('should report no problem when a role body names the toolchain terms only inside longer words', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/verifier.md': 'Wind the yarnball.\nThe jester runs jestful-checks and a yarn_cache step.\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report the toolchain term when it starts the line and when it ends the line', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/verifier.md': 'yarn runs first.\nThe last word is jest\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/verifier.md:1 yarn', 'agent-factory/roles/verifier.md:2 jest']);
	});

	test('should report no problem when a letter is right before or right after the toolchain term', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/verifier.md': 'Run ayarn once.\nRun yarnb once.\nRun ajest once.\nRun jestb once.\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report no problem when a digit is right before or right after the toolchain term', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/verifier.md': 'Run 2yarn once.\nRun yarn2 once.\nRun 3jest once.\nRun jest3 once.\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report no problem when an underscore is right before or right after the toolchain term', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/verifier.md': 'Run _yarn once.\nRun yarn_ once.\nRun _jest once.\nRun jest_ once.\n',
		});

		assert.deepEqual(problems, []);
	});

	test('should report the toolchain term when a hyphen is right before or right after it', () => {
		const problems = toolchainProblemsOf({
			'agent-factory/roles/verifier.md': 'Read x-yarn once.\nRead yarn-lock.yaml once.\nRun x-jest once.\nRun jest-cli once.\n',
		});

		assert.deepEqual(problems, [
			'agent-factory/roles/verifier.md:1 yarn',
			'agent-factory/roles/verifier.md:2 yarn',
			'agent-factory/roles/verifier.md:3 jest',
			'agent-factory/roles/verifier.md:4 jest',
		]);
	});
});

const CORE_LAYOUT_PATHS = [
	'roles/',
	'skills/',
	'hooks/',
	'scripts/',
	'providers/',
	'templates/',
	'bin/',
	'docs/',
	'roles.yaml',
	'README.md',
	'package.json',
	'biome.json',
	'tsconfig.json',
];

const PROJECT_PATHS = ['backend/', 'src/', 'api/', 'apps/web/'];

function layoutBinding(environmentPaths, docsPath) {
	return {
		product: { name: 'Orbitra' },
		tracker: { issue_prefix: 'ORB-', name: 'Skyboard' },
		toolchain: { package_manager: 'yarn', unit_test_runner: 'jest' },
		environments: [{ id: 'app', paths: environmentPaths, docs: { path: docsPath } }],
	};
}

describe('projectTermsOf core layout paths', () => {
	test('should drop the core layout paths without a ./ prefix when the environment paths name them', () => {
		const terms = outcomeOf(() => projectTermsOf(layoutBinding([...CORE_LAYOUT_PATHS, ...PROJECT_PATHS], 'handbook/')));

		assert.deepEqual(terms, ['ORB-', 'Orbitra', 'Skyboard', 'api/', 'apps/web/', 'backend/', 'handbook/', 'src/']);
	});

	test('should drop the core layout paths with a ./ prefix when the environment paths name them', () => {
		const terms = outcomeOf(() => projectTermsOf(layoutBinding([...CORE_LAYOUT_PATHS.map((entry) => `./${entry}`), ...PROJECT_PATHS], 'handbook/')));

		assert.deepEqual(terms, ['ORB-', 'Orbitra', 'Skyboard', 'api/', 'apps/web/', 'backend/', 'handbook/', 'src/']);
	});

	test('should drop a core layout docs path when the docs path is docs/', () => {
		const terms = outcomeOf(() => projectTermsOf(layoutBinding(['backend/'], 'docs/')));

		assert.deepEqual(terms, ['ORB-', 'Orbitra', 'Skyboard', 'backend/']);
	});

	test('should drop a core layout docs path with a ./ prefix when the docs path is ./docs/', () => {
		const terms = outcomeOf(() => projectTermsOf(layoutBinding(['backend/'], './docs/')));

		assert.deepEqual(terms, ['ORB-', 'Orbitra', 'Skyboard', 'backend/']);
	});
});

describe('findGenericTextProblems core layout paths', () => {
	const layoutProblemsOf = (files) =>
		withRepoTree(files, (root) => outcomeOf(() => findGenericTextProblems(root, layoutBinding(['bin/', 'backend/'], 'docs/'))));

	test('should report no problem when a role names the installed bin folder and the docs folder of the repository', () => {
		const problems = layoutProblemsOf({
			'agent-factory/roles/orchestrator.md': "Run `node .agent-factory/bin/ctx.mjs` first.\nRead the repository's `docs/` before the run.\n",
		});

		assert.deepEqual(problems, []);
	});

	test('should still report the role line when a role names the backend path', () => {
		const problems = layoutProblemsOf({
			'agent-factory/roles/orchestrator.md': 'Edit backend/ only.\n',
		});

		assert.deepEqual(problems, ['agent-factory/roles/orchestrator.md:1: names project term "backend/"']);
	});
});
