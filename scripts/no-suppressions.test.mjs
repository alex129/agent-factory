import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { PACKAGE_DIR } from './fixture-project.mjs';

const FOLDERS = ['bin', 'evals', 'hooks', 'scripts'];

const ENGINE_PATHS = [
	'scripts/orchestrate.ts',
	'scripts/orchestrate',
	'scripts/run-state.ts',
	'scripts/run-state',
	'scripts/review-consolidate.ts',
	'scripts/review-consolidate',
	'scripts/watch-run.ts',
];

const REPLACED_SOURCES = [
	'scripts/orchestrate.mjs',
	'scripts/run-state.mjs',
	'scripts/review-consolidate.mjs',
	'scripts/watch-run.mjs',
	'scripts/lib',
	'hooks/block-convention-writes.sh',
	'hooks/block-non-progress-writes.sh',
	'hooks/block-source-writes.sh',
	'hooks/block-test-writes.sh',
	'hooks/block-unscoped-runs.sh',
	'hooks/block-verification.sh',
	'hooks/codex-dispatch.sh',
	'hooks/danger-guard.sh',
	'hooks/record-agent-session.sh',
	'hooks/require-end.sh',
	'hooks/require-report.sh',
	'hooks/require-run-record.sh',
	'hooks/require-verify-wrapper.sh',
	'hooks/start-otel-receiver.sh',
	'hooks/lib/*.mjs',
	'hooks/lib/verification-patterns.sh',
];

const MODULE_SOURCES = [
	'scripts/binding-text-reader.mjs',
	'scripts/build.mjs',
	'scripts/check.mjs',
	'scripts/check/linter-exclusion.mjs',
	'scripts/check/run-checks.mjs',
	'scripts/check/security-skill.mjs',
	'scripts/context/ctx.mjs',
	'scripts/context/ctx-consumers.mjs',
	'scripts/context/ctx-conventions.mjs',
	'scripts/context/ctx-diff.mjs',
	'scripts/context/ctx-file.mjs',
	'scripts/context/ctx-git.mjs',
	'scripts/context/ctx-options.mjs',
	'scripts/context/ctx-text.mjs',
	'scripts/context/ctx-tsconfig.mjs',
	'scripts/diff-size.mjs',
	'scripts/otel-' + 'receiver' + '.mjs',
	'scripts/otel-receiver-address.mjs',
	'scripts/project-binding.mjs',
	'scripts/run-metrics.mjs',
	'scripts/run-metrics-block.mjs',
	'scripts/run-metrics-section.mjs',
	'scripts/run-metrics-tokens.mjs',
];

const RULES = [
	'complexity/noExcessiveCognitiveComplexity',
	'complexity/noExcessiveLinesPerFunction',
	'complexity/useMaxParams',
	'style/noExcessiveLinesPerFile',
	'style/noNestedTernary',
	'nursery/noExcessiveNestedCallbacks',
];

const RULE_NAMES = RULES.map((rule) => rule.split('/')[1]).join('|');
const SUPPRESSION = new RegExp(
	`biome-ignore(?:-all|-start)?\\s+lint(?:/(?:complexity|style|nursery))?(?:/(?:${RULE_NAMES}))?(?=[\\s:(])|@ts-(?:ignore|expect-error)`,
);

function suppressionsIn(text) {
	return text.split('\n').flatMap((line, index) => (SUPPRESSION.test(line) ? [`${index + 1}: ${line.trim()}`] : []));
}

function trackedFiles(paths) {
	return execFileSync('git', ['ls-files', '-z', '--', ...paths], { cwd: PACKAGE_DIR, encoding: 'utf8' })
		.split('\0')
		.filter((file) => file !== '' && existsSync(join(PACKAGE_DIR, file)));
}

function suppressionsUnder(paths) {
	return trackedFiles(paths).flatMap((file) => suppressionsIn(readFileSync(join(PACKAGE_DIR, file), 'utf8')).map((hit) => `${file}:${hit}`));
}

const ignore = (form, target) => `// biome-${form} ${target}: sample reason`;

describe('suppression detector', () => {
	for (const rule of RULES) {
		for (const form of ['ignore', 'ignore-all', 'ignore-start']) {
			test(`should report the line when a biome-${form} names ${rule}`, () => {
				const line = ignore(form, `lint/${rule}`);
				assert.deepEqual(suppressionsIn(`const a = 1;\n\t${line}\n`), [`2: ${line}`]);
			});
		}
	}

	for (const target of ['lint', 'lint/complexity', 'lint/style', 'lint/nursery']) {
		test(`should report the line when a biome-ignore names the whole ${target} group`, () => {
			assert.equal(suppressionsIn(ignore('ignore', target)).length, 1);
		});
	}

	for (const directive of ['ignore', 'expect-error']) {
		test(`should report the line when it holds a ts ${directive} directive`, () => {
			assert.equal(suppressionsIn(`// @ts-${directive}`).length, 1);
		});
	}

	test('should report nothing when a biome-ignore names another rule', () => {
		assert.deepEqual(suppressionsIn(ignore('ignore', 'lint/complexity/useLiteralKeys')), []);
	});
});

describe('suppressions in the converted folders', () => {
	test('should find no suppression in the git-tracked files', () => {
		assert.deepEqual(suppressionsUnder(FOLDERS), []);
	});
});

describe('suppressions in the run engine', () => {
	test('should match a git-tracked file for every listed path when the engine is converted', () => {
		assert.deepEqual(
			ENGINE_PATHS.filter((path) => trackedFiles([path]).length === 0),
			[],
		);
	});

	test('should leave no replaced source when the engine and the hooks are converted', () => {
		assert.deepEqual(trackedFiles(REPLACED_SOURCES), []);
	});

	test('should find no suppression in the git-tracked files of the engine', () => {
		assert.deepEqual(suppressionsUnder(ENGINE_PATHS), []);
	});
});

describe('the sources of the build, the binding, the checks, the metrics, the receiver and the context command', () => {
	test('should leave no replaced source when they are converted to TypeScript', () => {
		assert.deepEqual(trackedFiles(MODULE_SOURCES), []);
	});
});
