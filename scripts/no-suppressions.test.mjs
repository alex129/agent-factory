import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { PACKAGE_DIR } from './fixture-project.mjs';

const FOLDERS = ['bin', 'evals'];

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

function trackedFiles() {
	return execFileSync('git', ['ls-files', '-z', '--', ...FOLDERS], { cwd: PACKAGE_DIR, encoding: 'utf8' })
		.split('\0')
		.filter(Boolean);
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
		const found = trackedFiles().flatMap((file) => suppressionsIn(readFileSync(join(PACKAGE_DIR, file), 'utf8')).map((hit) => `${file}:${hit}`));
		assert.deepEqual(found, []);
	});
});
