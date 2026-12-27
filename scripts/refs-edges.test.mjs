import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { bundleEntryPoints } from './bundle.ts';
import { project, REPO, REPO_LINES, USE, write } from './fixture-run/lsp-project.mjs';
import { classSymbol, createLspStub, functionSymbol, namespaceSymbol } from './fixture-run/lsp-stub.mjs';
import { captureStream, createTempDir, disposeFixtureProjects, PACKAGE_DIR } from './fixture-project.mjs';
import { main } from './refs.ts';

after(disposeFixtureProjects);

const changeLine = (root, lineNumber, text) => write(root, REPO, `${REPO_LINES.with(lineNumber - 1, text).join('\n')}\n`);

async function changedHeadings(root, scenario) {
	const stdout = captureStream(false);
	const stderr = captureStream(false);
	const stub = createLspStub(scenario);
	const code = await main(['--changed', 'HEAD'], { cwd: root, env: { ...process.env, ...stub.env }, stdout, stderr });
	assert.equal(code, 0, stderr.text());
	return stdout
		.text()
		.split('\n')
		.filter((line) => line.startsWith('## references '))
		.map((line) => line.slice(line.indexOf('#', 3) + 1));
}

describe('the symbols of a changed file', () => {
	test('should ask for a constructor as a method of its class', async () => {
		const root = project();
		changeLine(root, 3, '\t\treturn 10;');
		const owner = {
			...classSymbol('Repo', [1, 9]),
			children: { Constructor: [{ name: 'constructor', body_location: { start_line: 1, end_line: 3 } }] },
		};

		const asked = await changedHeadings(root, { overview: { [REPO]: { Class: ['Repo'] } }, symbols: { [`${REPO}#Repo`]: [owner] } });

		assert.deepEqual(asked, ['Repo/constructor']);
	});

	test('should reach a class through nested namespaces', async () => {
		const root = project();
		changeLine(root, 5, '\tcount = 0;');
		const outer = {
			...namespaceSymbol('Outer', [1, 9], []),
			children: { Namespace: [{ name: 'Inner', body_location: { start_line: 1, end_line: 7 }, children: { Class: [classBody('Repo', 3, 6)] } }] },
		};

		const asked = await changedHeadings(root, { overview: { [REPO]: { Module: ['Outer'] } }, symbols: { [`${REPO}#Outer`]: [outer] } });

		assert.deepEqual(asked, ['Outer/Inner/Repo']);
	});

	test('should print the error of a name the server cannot resolve and ask for the others', async () => {
		const root = project();
		changeLine(root, 12, '\treturn 30;');

		const asked = await changedHeadings(root, {
			overview: { [REPO]: { Class: ['Repo'], Function: ['free'] } },
			symbolErrors: { [`${REPO}#Repo`]: 'ValueError: No symbol with name Repo found' },
			symbols: { [`${REPO}#free`]: [functionSymbol('free', [11, 13])] },
		});

		assert.deepEqual(asked, ['free', 'Repo']);
	});

	test('should leave out a symbol with no location when a file is changed in full', async () => {
		const root = project();
		const fresh = 'apps/api/src/orders/fresh.ts';
		write(root, fresh, 'export function one() {}\n');

		const asked = await changedHeadings(root, {
			overview: { [fresh]: { Function: ['one', 'ghost'] } },
			symbols: { [`${fresh}#one`]: [functionSymbol('one', [1, 1])], [`${fresh}#ghost`]: [{ name_path: 'ghost', kind: 'Function' }] },
		});

		assert.deepEqual(asked, ['one']);
	});
});

function classBody(name, start, end) {
	return { name, body_location: { start_line: start, end_line: end } };
}

describe('refs without HOME', () => {
	test('should write the state of Serena under the home of the user', async () => {
		const root = project();
		const stub = createLspStub();
		const env = { ...process.env, ...stub.env };
		delete env.HOME;
		const previous = process.env.HOME;
		process.env.HOME = stub.home;
		try {
			const code = await main([`${REPO}#free`], { cwd: root, env, stdout: captureStream(false), stderr: captureStream(false) });

			assert.equal(code, 0);
		} finally {
			process.env.HOME = previous;
		}
		assert.ok(stub.starts()[0].serenaHome.startsWith(join(stub.home, '.cache', 'agent-factory', 'lsp')), stub.starts()[0].serenaHome);
	});
});

describe('the bundled refs.mjs', () => {
	test('should answer from the bundle with no dependency of its own', () => {
		const outDir = createTempDir('af-refs-bundle');
		bundleEntryPoints({ coreDir: PACKAGE_DIR, outDir });
		const root = project();
		const stub = createLspStub({ references: { [`${REPO}#free`]: { [USE]: [1] } } });

		const result = spawnSync(process.execPath, [join(outDir, 'refs.mjs'), `${REPO}#free`], {
			cwd: root,
			encoding: 'utf8',
			env: { ...process.env, ...stub.env },
		});

		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, `## references ${REPO}#free\n${USE}:1\n`);
	});
});
