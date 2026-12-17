import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { after, test } from 'node:test';
import { captureStream, createTempDir, disposeFixtureProjects, filesUnder, gitInit, PACKAGE_DIR } from '../scripts/fixture-project.mjs';
import { update } from './agent-factory.mjs';
import { createReporter } from './reporter.mjs';

after(disposeFixtureProjects);

const COMPARED_DIRS = ['.agent-factory/core', '.agent-factory/bin'];
const FIX_INSTRUCTIONS = 'Run `node bin/agent-factory.mjs update --from .`, then `node .agent-factory/bin/build.mjs`, and commit the result.';

function relativeFilesUnder(root, relativeDir) {
	return filesUnder(join(root, relativeDir))
		.map((file) => relative(root, file))
		.sort();
}

function compareCopies(installedRoot, generatedRoot) {
	const problems = [];
	for (const dir of COMPARED_DIRS) {
		const generated = relativeFilesUnder(generatedRoot, dir);
		const installed = new Set(relativeFilesUnder(installedRoot, dir));
		for (const path of generated) {
			if (!installed.has(path)) {
				problems.push(`missing: ${path}`);
				continue;
			}
			installed.delete(path);
			const same = readFileSync(join(generatedRoot, path)).equals(readFileSync(join(installedRoot, path)));
			if (!same) problems.push(`differs: ${path}`);
		}
		for (const path of installed) problems.push(`extra: ${path}`);
	}
	return problems;
}

test('should match the checkout self-consumed core and bin when update runs from the checkout sources', async () => {
	const previousCwd = process.cwd();
	process.chdir(PACKAGE_DIR);
	try {
		const generated = createTempDir('af-self-consumed');
		gitInit(generated);
		const reporter = createReporter({ stream: captureStream(false), errorStream: captureStream(false), env: {} });
		await update({ projectRoot: generated, from: PACKAGE_DIR, reporter });
		const problems = compareCopies(PACKAGE_DIR, generated);
		assert.deepEqual(
			problems,
			[],
			`The installed copy of the core in this repo is out of date with its sources.\n${problems.join('\n')}\n${FIX_INSTRUCTIONS}`,
		);
	} finally {
		process.chdir(previousCwd);
	}
});
