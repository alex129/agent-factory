import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TEMPLATES_DIR = dirname(fileURLToPath(import.meta.url));
const BIOME_BIN = createRequire(import.meta.url).resolve('@biomejs/biome/bin/biome');

const ENV_RULES = {
	'ts-backend': [
		['correctness', 'noUndeclaredDependencies'],
		['suspicious', 'noConsole'],
	],
	'ts-shared': [['correctness', 'noUndeclaredDependencies']],
};

const RULES = {
	'ts-backend': [
		'enum-value-uppercase',
		'event-name-form',
		'no-application-parent-relative-import',
		'no-bare-catch',
		'no-integration-test-sleep',
		'no-repository-transaction',
		'no-throw-plain-error',
		'no-use-case-prisma-fastify-import',
		'no-status-code-literal',
		'test-title-should-when',
		'no-zod-native-enum',
		'no-stub-global',
		'criteria-builders-typed',
		'no-container-register',
	],
	'ts-web': [
		'no-api-object-wrapper',
		'no-double-negation-enabled',
		'no-hook-return-type-cast',
		'no-query-client-clear',
		'no-client-response-parse',
		'no-hardcoded-query-key',
		'no-stub-global',
		'no-e2e-skip-or-retries',
		'no-e2e-string-locator',
		'no-e2e-time-waits',
		'no-file-level-serial',
		'no-zod-native-enum',
		'no-exported-helper-function',
	],
	'ts-mobile': [
		'no-deep-relative-import',
		'no-on-mouse-down',
		'no-stub-global',
		'no-e2e-skip-or-retries',
		'no-e2e-string-locator',
		'no-e2e-time-waits',
		'no-file-level-serial',
		'no-hardcoded-query-key',
		'no-client-response-parse',
		'no-exported-helper-function',
		'no-zod-native-enum',
	],
	'ts-shared': ['no-alias-import', 'no-date-in-contract', 'no-exported-helper-function', 'no-zod-native-enum'],
};

const DOCS = {
	'ts-backend': ['architecture.md', 'conventions.md'],
	'ts-web': ['architecture.md', 'conventions.md'],
	'ts-mobile': ['architecture.md', 'conventions.md'],
	'ts-shared': ['conventions.md'],
};

const TEMPLATE_NAMES = ['base', ...Object.keys(RULES)];
const FORBIDDEN_TERMS = ['Fluxput', 'FLUX-', 'WorkOrder', 'WorkSheet', 'apps/', 'packages/', '@packages/', '{{'];
const JSX_RULES = ['no-on-mouse-down'];
const ENFORCED_BY_LINE = /^Enforced by: Biome · ([a-z0-9-]+)$/;

const workspaces = [];

after(() => {
	for (const workspace of workspaces) rmSync(workspace, { recursive: true, force: true });
});

function templatePath(...segments) {
	return join(TEMPLATES_DIR, ...segments);
}

function readJson(file) {
	return JSON.parse(readFileSync(file, 'utf8'));
}

function filesUnder(dir) {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name));
}

function templateFiles(name) {
	assert.ok(existsSync(templatePath(name)), `templates/${name} is missing`);
	return filesUnder(templatePath(name)).filter((file) => !file.endsWith('.test.mjs'));
}

function gritReferencesOf(value) {
	if (typeof value === 'string') return value.endsWith('.grit') ? [value] : [];
	if (Array.isArray(value)) return value.flatMap(gritReferencesOf);
	if (value !== null && typeof value === 'object') return Object.values(value).flatMap(gritReferencesOf);
	return [];
}

function overridesOf(config, rule) {
	return (config.overrides ?? []).filter((override) => (override.plugins ?? []).some((plugin) => basename(plugin) === `${rule}.grit`));
}

function sampleExtension(rule) {
	return JSX_RULES.includes(rule) ? 'tsx' : 'ts';
}

function concretePath(pattern, extension) {
	const segments = pattern.split('/');
	return segments
		.map((segment, index) => {
			const isLast = index === segments.length - 1;
			if (segment === '**' || segment === '*') return isLast ? `sample.${extension}` : 'sample';
			return segment.replaceAll('*', 'sample');
		})
		.join('/');
}

function destinationOf(override, extension) {
	const positives = (override.includes ?? []).filter((entry) => !entry.startsWith('!'));
	assert.ok(positives.length > 0, `override of ${JSON.stringify(override.plugins)} has no positive includes`);
	const fitting = positives.find((entry) => {
		const last = entry.split('/').at(-1);
		return last === '**' || last === '*' || extname(last) === `.${extension}`;
	});
	return concretePath(fitting ?? positives[0], extension);
}

function createWorkspace(template, rule, override) {
	const workspace = mkdtempSync(join(tmpdir(), `af-template-${template}-`));
	workspaces.push(workspace);
	cpSync(templatePath(template, 'biome'), join(workspace, 'biome'), { recursive: true });
	const config = readJson(templatePath(template, 'biome.json'));
	const plugin = override.plugins.find((entry) => basename(entry) === `${rule}.grit`);
	config.vcs = { ...config.vcs, enabled: false };
	config.overrides = [{ ...override, plugins: [plugin] }];
	writeFileSync(join(workspace, 'biome.json'), JSON.stringify(config, null, '\t'));
	return workspace;
}

function lintSample(template, rule, kind) {
	const extension = sampleExtension(rule);
	const sample = templatePath(template, 'rule-tests', `${rule}.${kind}.${extension}`);
	assert.ok(existsSync(sample), `rule-tests/${rule}.${kind}.${extension} is missing in ${template}`);
	assert.ok(existsSync(templatePath(template, 'biome', `${rule}.grit`)), `biome/${rule}.grit is missing in ${template}`);
	const config = readJson(templatePath(template, 'biome.json'));
	const overrides = overridesOf(config, rule);
	assert.equal(overrides.length, 1, `${template} must wire ${rule} in exactly one override`);
	const workspace = createWorkspace(template, rule, overrides[0]);
	const relativePath = destinationOf(overrides[0], extension);
	mkdirSync(join(workspace, dirname(relativePath)), { recursive: true });
	cpSync(sample, join(workspace, relativePath));
	const result = spawnSync(process.execPath, [BIOME_BIN, 'lint', '--reporter=json', '--max-diagnostics=none', relativePath], {
		cwd: workspace,
		encoding: 'utf8',
	});
	const report = JSON.parse(result.stdout);
	const diagnostics = (report.diagnostics ?? []).map((diagnostic) => ({
		category: diagnostic.category,
		severity: diagnostic.severity,
		description: diagnostic.description,
	}));
	return { status: result.status, diagnostics, plugin: diagnostics.filter((diagnostic) => diagnostic.category === 'plugin'), relativePath };
}

describe('template files', () => {
	test('should ship the base instructions', () => {
		assert.ok(existsSync(templatePath('base', 'instructions.md')), 'base/instructions.md is missing');
	});

	for (const [template, docs] of Object.entries(DOCS)) {
		test(`should ship the docs of ${template}`, () => {
			for (const doc of docs) assert.ok(existsSync(templatePath(template, 'docs', doc)), `${template}/docs/${doc} is missing`);
		});

		test(`should ship no other doc than the expected ones in ${template}`, () => {
			const shipped = readdirSync(templatePath(template, 'docs')).sort();
			assert.deepEqual(shipped, [...docs].sort());
		});
	}

	test('should list 29 unique rules across the TypeScript templates', () => {
		assert.equal(new Set(Object.values(RULES).flat()).size, 29);
	});

	test('should state a Simplicity section in the base instructions', () => {
		const text = readFileSync(templatePath('base', 'instructions.md'), 'utf8');
		assert.match(text, /^## Simplicity$/m);
	});

	test('should state the conventional commit header limit in the base instructions', () => {
		const text = readFileSync(templatePath('base', 'instructions.md'), 'utf8');
		assert.match(text, /conventional commits/i);
		assert.match(text, /100/);
	});
});

describe('template content is project neutral', () => {
	for (const template of TEMPLATE_NAMES) {
		test(`should contain no Fluxput term nor unresolved token in ${template}`, () => {
			const files = templateFiles(template);
			assert.ok(files.length > 0, `templates/${template} ships no file`);
			const hits = [];
			for (const file of files) {
				const text = readFileSync(file, 'utf8');
				for (const term of FORBIDDEN_TERMS) if (text.includes(term)) hits.push(`${file.slice(TEMPLATES_DIR.length + 1)}: ${term}`);
			}
			assert.deepEqual(hits, []);
		});
	}
});

describe('template docs mention only the shipped rules', () => {
	for (const template of Object.keys(RULES)) {
		test(`should mention no grit file and name only shipped rules in the docs of ${template}`, () => {
			const docs = filesUnder(templatePath(template, 'docs')).filter((file) => file.endsWith('.md'));
			assert.ok(docs.length > 0, `${template} ships no docs`);
			const problems = [];
			for (const file of docs) {
				const label = file.slice(TEMPLATES_DIR.length + 1);
				for (const [index, line] of readFileSync(file, 'utf8').split('\n').entries()) {
					if (line.includes('.grit') || line.includes('(Biome:')) problems.push(`${label}:${index + 1} mentions a grit file`);
					if (!line.includes('Enforced by')) continue;
					const match = ENFORCED_BY_LINE.exec(line);
					if (match === null) problems.push(`${label}:${index + 1} is not of the form "Enforced by: Biome · <rule>"`);
					else if (!RULES[template].includes(match[1])) problems.push(`${label}:${index + 1} names ${match[1]}, which ${template} does not ship`);
				}
			}
			assert.deepEqual(problems, []);
		});
	}
});

describe('ts-backend docs use query-criteria and named-di', () => {
	const docsText = () =>
		DOCS['ts-backend'].map((doc) => readFileSync(templatePath('ts-backend', 'docs', doc), 'utf8')).join('\n');

	test('should name query-criteria and named-di and not the in-project criteria folder in the docs of ts-backend', () => {
		const text = docsText();
		assert.match(text, /query-criteria/);
		assert.match(text, /query-criteria\/prisma/);
		assert.match(text, /named-di/);
		assert.doesNotMatch(text, /domain\/shared\/criteria/);
	});

	test('should state an Enforced by line in the conventions of ts-backend for each of its two new rules', () => {
		const lines = readFileSync(templatePath('ts-backend', 'docs', 'conventions.md'), 'utf8').split('\n');
		for (const rule of ['criteria-builders-typed', 'no-container-register']) {
			assert.ok(lines.includes(`Enforced by: Biome · ${rule}`), `conventions.md lacks the Enforced by line of ${rule}`);
		}
	});
});

describe('template rule sets', () => {
	for (const [template, rules] of Object.entries(RULES)) {
		test(`should ship exactly the expected grit files in ${template}`, () => {
			assert.ok(existsSync(templatePath(template, 'biome')), `${template}/biome is missing`);
			const shipped = readdirSync(templatePath(template, 'biome')).sort();
			assert.deepEqual(shipped, rules.map((rule) => `${rule}.grit`).sort());
		});

		test(`should reference every grit file of ${template} in its biome.json and nothing else`, () => {
			assert.ok(existsSync(templatePath(template, 'biome.json')), `${template}/biome.json is missing`);
			const references = gritReferencesOf(readJson(templatePath(template, 'biome.json')));
			for (const reference of references) {
				assert.ok(existsSync(templatePath(template, reference)), `${template}: ${reference} has no file`);
			}
			assert.deepEqual([...new Set(references.map((reference) => basename(reference)))].sort(), rules.map((rule) => `${rule}.grit`).sort());
		});

		test(`should ship one bad and one good sample per rule in ${template} and nothing else`, () => {
			assert.ok(existsSync(templatePath(template, 'rule-tests')), `${template}/rule-tests is missing`);
			const expected = rules.flatMap((rule) => [`${rule}.bad.${sampleExtension(rule)}`, `${rule}.good.${sampleExtension(rule)}`]);
			assert.deepEqual(readdirSync(templatePath(template, 'rule-tests')).sort(), expected.sort());
		});

		test(`should point every grit message of ${template} at the template docs marker`, () => {
			for (const rule of rules) {
				const file = templatePath(template, 'biome', `${rule}.grit`);
				assert.ok(existsSync(file), `${template}/biome/${rule}.grit is missing`);
				assert.match(readFileSync(file, 'utf8'), /@@DOCS@@\/[a-z-]+\.md/, `${template}/${rule}`);
			}
		});
	}

	test('should word the double negation message with Nullable-free guidance in ts-web', () => {
		const text = readFileSync(templatePath('ts-web', 'biome', 'no-double-negation-enabled.grit'), 'utf8');
		assert.ok(text.includes('id: string | null'));
		assert.ok(text.includes('enabled: id !== null'));
		assert.ok(!text.includes('Nullable'));
	});

	for (const template of ['ts-web', 'ts-mobile']) {
		test(`should not mention waitForAnimationsToSettle in the time waits message of ${template}`, () => {
			const text = readFileSync(templatePath(template, 'biome', 'no-e2e-time-waits.grit'), 'utf8');
			assert.ok(!text.includes('waitForAnimationsToSettle'));
		});
	}
});

describe('template biome.json', () => {
	for (const [template, rules] of Object.entries(RULES)) {
		test(`should carry the shared linter rules and no project import restriction in ${template}`, () => {
			assert.ok(existsSync(templatePath(template, 'biome.json')), `${template}/biome.json is missing`);
			const config = readJson(templatePath(template, 'biome.json'));
			const linter = config.linter.rules;
			assert.equal(linter.preset, 'recommended');
			assert.equal(linter.style.noNonNullAssertion, 'error');
			assert.equal(linter.style.useImportType, 'off');
			assert.equal(linter.performance.noBarrelFile, 'error');
			assert.equal(linter.performance.noReExportAll, 'error');
			assert.equal(linter.complexity.noStaticOnlyClass, 'off');
			assert.equal(linter.correctness.noUnusedPrivateClassMembers, 'off');
			assert.equal(linter.style.noRestrictedImports, undefined);
			assert.ok(!JSON.stringify(config).includes('noRestrictedImports'));
			assert.match(config.$schema, /\/2\.5\.14\/schema\.json$/);
		});

		test(`should wire every rule of ${template} in exactly one override with its own includes`, () => {
			const config = readJson(templatePath(template, 'biome.json'));
			for (const rule of rules) {
				const overrides = overridesOf(config, rule);
				assert.equal(overrides.length, 1, `${rule} must be wired in exactly one override`);
				assert.ok(Array.isArray(overrides[0].includes) && overrides[0].includes.length > 0, `${rule} override has no includes`);
				assert.equal(overrides[0].plugins.length, 1, `${rule} override must carry only its own plugin`);
			}
			const pluginOverrides = config.overrides.filter((override) => (override.plugins ?? []).length > 0);
			assert.equal(pluginOverrides.length, rules.length);
		});

		test(`should reference only files under its own biome folder and no sample or test in ${template}`, () => {
			const config = readJson(templatePath(template, 'biome.json'));
			for (const reference of gritReferencesOf(config)) {
				assert.match(reference, /^\.\/biome\/[a-z0-9-]+\.grit$/, `${template}: ${reference} is outside ./biome/`);
			}
			const text = JSON.stringify(config);
			assert.ok(!text.includes('rule-tests'), `${template}/biome.json references rule-tests`);
			assert.ok(!text.includes('.test.mjs'), `${template}/biome.json references a test file`);
			assert.ok(!text.includes('../'), `${template}/biome.json climbs out of the template`);
		});

		const envRules = ENV_RULES[template] ?? [];
		test(`should enable the environment rules of ${template} in overrides without plugins`, { skip: envRules.length === 0 }, () => {
			const config = readJson(templatePath(template, 'biome.json'));
			for (const [group, name] of envRules) {
				const enabling = (config.overrides ?? []).filter(
					(override) => (override.plugins ?? []).length === 0 && override.linter?.rules?.[group]?.[name] !== undefined,
				);
				assert.ok(enabling.length >= 1, `${template} must have an override enabling ${group}.${name}`);
			}
		});
	}
});

describe('template rules on their samples', () => {
	for (const [template, rules] of Object.entries(RULES)) {
		for (const rule of rules) {
			test(`should report ${rule} on its bad sample in ${template}`, () => {
				const { status, plugin, diagnostics, relativePath } = lintSample(template, rule, 'bad');
				assert.ok(plugin.length > 0, `${template}/${rule}: no plugin diagnostic on ${relativePath}, got ${JSON.stringify(diagnostics)}`);
				assert.ok(
					plugin.every((diagnostic) => diagnostic.severity === 'error'),
					`${template}/${rule}: expected error severity, got ${JSON.stringify(plugin)}`,
				);
				assert.notEqual(status, 0, `${template}/${rule}: biome lint exited 0 on ${relativePath}`);
			});

			test(`should report nothing on the good sample of ${rule} in ${template}`, () => {
				const { status, plugin, diagnostics, relativePath } = lintSample(template, rule, 'good');
				assert.deepEqual(plugin, [], `${template}/${rule}: the good sample at ${relativePath} is flagged`);
				assert.equal(status, 0, `${template}/${rule}: biome lint failed on ${relativePath}: ${JSON.stringify(diagnostics)}`);
			});
		}
	}
});
