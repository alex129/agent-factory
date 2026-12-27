import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { parse as parseYaml } from 'yaml';
import { classSymbol, createLspStub, functionSymbol, namespaceSymbol } from './fixture-run/lsp-stub.mjs';
import { git, OTHER, project, RECORD, read, REPO, REPO_LINES, USE, write } from './fixture-run/lsp-project.mjs';
import { captureStream, createTempDir, disposeFixtureProjects, PACKAGE_DIR } from './fixture-project.mjs';
import { main } from './refs.ts';

after(disposeFixtureProjects);

const REPO_SYMBOLS = {
	overview: { [REPO]: { Class: ['Repo'], Function: ['free'] } },
	symbols: {
		[`${REPO}#Repo`]: [
			classSymbol(
				'Repo',
				[1, 9],
				[
					['save', [2, 4]],
					['find', [6, 8]],
				],
			),
		],
		[`${REPO}#free`]: [functionSymbol('free', [11, 13])],
	},
};

async function refs(root, stub, args, { env = {}, timeoutMs } = {}) {
	const stdout = captureStream(false);
	const stderr = captureStream(false);
	const code = await main(args, { cwd: root, env: { ...process.env, ...stub.env, ...env }, stdout, stderr, timeoutMs });
	return { code, stdout: stdout.text(), stderr: stderr.text() };
}

function sectionOf(stdout, file, symbol) {
	const lines = stdout.split('\n');
	const start = lines.indexOf(`## references ${file}#${symbol}`);
	assert.notEqual(start, -1, `no heading for ${file}#${symbol} in:\n${stdout}`);
	const end = lines.findIndex((line, index) => index > start && (line.startsWith('## ') || line.startsWith('not asked:')));
	return lines.slice(start + 1, end === -1 ? undefined : end).filter(Boolean);
}

const headingsOf = (stdout) =>
	stdout
		.split('\n')
		.filter((line) => line.startsWith('## references '))
		.map((line) => line.slice('## references '.length));

const recordsOf = (root) =>
	read(root, RECORD)
		.split('\n')
		.filter(Boolean)
		.map((line) => JSON.parse(line));

const change = (root, lineNumber, text) => write(root, REPO, `${REPO_LINES.with(lineNumber - 1, text).join('\n')}\n`);

async function changed(root, stub) {
	const result = await refs(root, stub, ['--changed', 'HEAD']);
	assert.equal(result.code, 0, result.stderr);
	return result;
}

function oneLineCause(result) {
	assert.equal(result.code, 1, result.stdout);
	const lines = result.stderr.trim().split('\n');
	assert.equal(lines.length, 1, result.stderr);
	return lines[0];
}

async function assertStopped(pid) {
	for (let attempt = 0; attempt < 50; attempt += 1) {
		try {
			process.kill(pid, 0);
		} catch (error) {
			assert.equal(error.code, 'ESRCH');
			return;
		}
		await sleep(100);
	}
	assert.fail(`process ${pid} is still alive`);
}

describe('refs <file>#<symbol>', () => {
	test('should print each use as path and line, sorted by path and line number, under the heading of the symbol', async () => {
		const stub = createLspStub({ references: { [`${REPO}#Repo/save`]: { [USE]: [10, 2], [OTHER]: [4] } } });

		const result = await refs(project(), stub, [`${REPO}#Repo/save`]);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'Repo/save'), [`${OTHER}:4`, `${USE}:2`, `${USE}:10`]);
	});

	test('should print one heading per symbol when several are asked', async () => {
		const stub = createLspStub({ references: { [`${REPO}#free`]: { [USE]: [1] }, [`${REPO}#Repo`]: { [OTHER]: [3] } } });

		const result = await refs(project(), stub, [`${REPO}#free`, `${REPO}#Repo`]);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), [`${USE}:1`]);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'Repo'), [`${OTHER}:3`]);
	});

	test('should print 30 uses and the count of the rest when there are more', async () => {
		const lines = Array.from({ length: 35 }, (_, index) => index + 1);
		const stub = createLspStub({ references: { [`${REPO}#free`]: { [USE]: lines } } });

		const result = await refs(project(), stub, [`${REPO}#free`]);

		const section = sectionOf(result.stdout, REPO, 'free');
		assert.equal(section.length, 31, result.stdout);
		assert.equal(section[29], `${USE}:30`);
		assert.equal(section[30], '… 5 more');
	});

	test('should print the lines of a long answer by asking for a large answer', async () => {
		const stub = createLspStub({ long: true, references: { [`${REPO}#free`]: { [USE]: [7] } } });

		const result = await refs(project(), stub, [`${REPO}#free`]);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), [`${USE}:7`]);
	});

	test('should print the files that name the symbol when the server finds no use', async () => {
		const root = project({ files: { [USE]: 'repo.stashTotals();\n', [OTHER]: 'const saved = 1;\n' } });

		const result = await refs(root, createLspStub(), [`${REPO}#Repo/stashTotals`]);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'Repo/stashTotals'), [`no use found by LSP; the name appears in 1 files: ${USE}`]);
	});

	test('should say no use was found by the server or by name when no other file names the symbol', async () => {
		const result = await refs(project(), createLspStub(), [`${REPO}#free`]);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), ['no use found by LSP or by name']);
	});

	test('should find by name a use that sits only in an untracked file', async () => {
		const root = project();
		write(root, OTHER, 'free();\n');

		const result = await refs(root, createLspStub(), [`${REPO}#free`]);

		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), [`no use found by LSP; the name appears in 1 files: ${OTHER}`]);
	});

	test('should name at most 30 files and count all of them when many name the symbol', async () => {
		const files = Object.fromEntries(Array.from({ length: 32 }, (_, index) => [`apps/api/src/orders/u${10 + index}.ts`, 'free();\n']));

		const result = await refs(project({ files }), createLspStub(), [`${REPO}#free`]);

		const [line] = sectionOf(result.stdout, REPO, 'free');
		assert.match(line, /^no use found by LSP; the name appears in 32 files: /);
		assert.equal(line.match(/apps\/api\/src\/orders\/u\d+\.ts/g).length, 30, line);
	});

	test('should print the error of one symbol under its heading and answer the others', async () => {
		const stub = createLspStub({
			errors: { [`${REPO}#missing`]: 'ValueError: No symbol with name missing found\nin file' },
			references: { [`${REPO}#free`]: { [USE]: [1] } },
		});

		const result = await refs(project(), stub, [`${REPO}#missing`, `${REPO}#free`]);

		assert.equal(result.code, 0, result.stderr);
		assert.match(sectionOf(result.stdout, REPO, 'missing').join('\n'), /No symbol with name missing found/);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), [`${USE}:1`]);
	});

	test('should print the overload error of the server under the heading', async () => {
		const stub = createLspStub({ errors: { [`${REPO}#free`]: 'ValueError: Found multiple symbols: free[0], free[1]' } });

		const result = await refs(project(), stub, [`${REPO}#free`]);

		assert.equal(result.code, 0, result.stderr);
		assert.match(sectionOf(result.stdout, REPO, 'free').join('\n'), /free\[0\], free\[1\]/);
	});

	test('should print the short text and every file with a use as JSON when --json is passed', async () => {
		const lines = Array.from({ length: 31 }, (_, index) => index + 1);
		const stub = createLspStub({ references: { [`${REPO}#free`]: { [OTHER]: lines, [USE]: [1] } } });

		const result = await refs(project(), stub, [`${REPO}#free`, '--json']);

		assert.equal(result.code, 0, result.stderr);
		const answer = JSON.parse(result.stdout);
		assert.deepEqual(answer.files, [OTHER, USE]);
		assert.match(answer.text, /^## references apps\/api\/src\/orders\/repo\.ts#free$/m);
		assert.match(answer.text, /^… 2 more$/m);
	});

	for (const args of [[], [REPO], ['--changed'], ['--unknown']]) {
		test(`should exit 2 with the usage when the arguments are ${JSON.stringify(args)}`, async () => {
			const stub = createLspStub();

			const result = await refs(project(), stub, args);

			assert.equal(result.code, 2, result.stderr);
			assert.match(result.stderr, /usage/i);
			assert.equal(stub.starts().length, 0);
		});
	}

	test('should run from the command line and leave no server running', async () => {
		const root = project();
		const stub = createLspStub({ references: { [`${REPO}#free`]: { [USE]: [1] } } });

		const result = spawnSync(process.execPath, [join(PACKAGE_DIR, 'scripts', 'refs.ts'), `${REPO}#free`], {
			cwd: root,
			encoding: 'utf8',
			env: { ...process.env, ...stub.env },
		});

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), [`${USE}:1`]);
		await assertStopped(stub.starts()[0].pid);
	});
});

describe('refs --changed <base>', () => {
	const asked = [
		['a method when a line of a method changes', 3, '\t\treturn 10;', ['Repo/save']],
		['the class when a changed line is in no method', 5, '\tcount = 0;', ['Repo']],
		['a top-level function when a line of it changes', 12, '\treturn 30;', ['free']],
		['no symbol when a changed line is in none', 14, 'const unused = 0;', []],
	];
	for (const [name, line, text, symbols] of asked) {
		test(`should ask for ${name}`, async () => {
			const root = project();
			change(root, line, text);

			const result = await changed(root, createLspStub(REPO_SYMBOLS));

			assert.deepEqual(
				headingsOf(result.stdout),
				symbols.map((symbol) => `${REPO}#${symbol}`),
			);
		});
	}

	const SPACE = 'apps/api/src/orders/space.ts';
	const SPACE_LINES = ['namespace N {', '\texport class A {', '\t\tcount = 0;', '\t\tm() {', '\t\t\treturn 1;', '\t\t}', '\t}', '}'];
	const SPACE_SYMBOLS = {
		overview: { [SPACE]: { Module: ['N'] } },
		symbols: { [`${SPACE}#N`]: [namespaceSymbol('N', [1, 8], [['A', [2, 7], [['m', [4, 6]]]]])] },
	};
	const inSpace = [
		['the method of a class inside a namespace when a line of it changes', 5, '\t\t\treturn 10;', 'N/A/m'],
		['the class inside a namespace when a changed line of it is in no method', 3, '\t\tcount = 1;', 'N/A'],
	];
	for (const [name, line, text, symbol] of inSpace) {
		test(`should ask for ${name}`, async () => {
			const root = project({ files: { [SPACE]: `${SPACE_LINES.join('\n')}\n` } });
			write(root, SPACE, `${SPACE_LINES.with(line - 1, text).join('\n')}\n`);
			const stub = createLspStub(SPACE_SYMBOLS);

			const result = await changed(root, stub);

			assert.deepEqual(headingsOf(result.stdout), [`${SPACE}#${symbol}`]);
			assert.equal(stub.calls('find_symbol')[0].args.depth, 3);
		});
	}

	test('should ask for the names its lines give when a file with a namespace is untracked', async () => {
		const root = project();
		write(root, SPACE, `${SPACE_LINES.join('\n')}\n`);

		const result = await changed(root, createLspStub(SPACE_SYMBOLS));

		assert.deepEqual(headingsOf(result.stdout), [`${SPACE}#N`, `${SPACE}#N/A`, `${SPACE}#N/A/m`]);
	});

	test('should touch the line of a hunk that only deletes and the next one', async () => {
		const root = project();
		write(root, REPO, `${REPO_LINES.toSpliced(4, 1).join('\n')}\n`);
		const stub = createLspStub({
			overview: REPO_SYMBOLS.overview,
			symbols: {
				...REPO_SYMBOLS.symbols,
				[`${REPO}#Repo`]: [
					classSymbol(
						'Repo',
						[1, 8],
						[
							['save', [2, 4]],
							['find', [5, 7]],
						],
					),
				],
				[`${REPO}#free`]: [functionSymbol('free', [10, 12])],
			},
		});

		const result = await changed(root, stub);

		assert.deepEqual(headingsOf(result.stdout), [`${REPO}#Repo/save`, `${REPO}#Repo/find`]);
	});

	test('should ask for the method of a Java class when the overview nests the members by default', async () => {
		const file = 'apps/api/src/orders/Repo.java';
		const lines = ['class Repo {', '\tint save() {', '\t\treturn 1;', '\t}', '}'];
		const root = project({ lsp: { languages: ['java'] }, files: { [file]: `${lines.join('\n')}\n` } });
		write(root, file, `${lines.with(2, '\t\treturn 10;').join('\n')}\n`);
		const stub = createLspStub({
			nested: { [file]: { Class: [{ Repo: { Method: ['save'] } }] } },
			overview: { [file]: { Class: ['Repo'] } },
			symbols: { [`${file}#Repo`]: [classSymbol('Repo', [1, 5], [['save', [2, 4]]])] },
		});

		const result = await changed(root, stub);

		assert.deepEqual(headingsOf(result.stdout), [`${file}#Repo/save`]);
	});

	test('should ask for both methods when one hunk reaches from one into the other', async () => {
		const root = project();
		const lines = REPO_LINES.toSpliced(2, 5, '\t\treturn 10;', '\t} // end', '\t// gap', '\tfind() { // again', '\t\treturn 20;');
		write(root, REPO, `${lines.join('\n')}\n`);

		const result = await changed(root, createLspStub(REPO_SYMBOLS));

		assert.deepEqual(headingsOf(result.stdout), [`${REPO}#Repo/save`, `${REPO}#Repo`, `${REPO}#Repo/find`]);
	});

	test('should not read an added line that looks like a hunk header as a hunk', async () => {
		const root = project();
		change(root, 14, '@@ -1 +12 @@');

		const result = await changed(root, createLspStub(REPO_SYMBOLS));

		assert.deepEqual(headingsOf(result.stdout), []);
	});

	test('should leave out a file marked generated with no value', async () => {
		const generated = 'apps/api/src/orders/generated.ts';
		const root = project({ files: { '.gitattributes': `${generated} linguist-generated\n` } });
		write(root, generated, 'export const built = 1;\n');
		const stub = createLspStub();

		await changed(root, stub);

		assert.deepEqual(stub.calls('get_symbols_overview'), []);
	});

	test('should print the error of a file the server fails to read and ask for the others', async () => {
		const broken = 'apps/api/src/orders/broken.ts';
		const root = project();
		write(root, broken, 'export const built = 1;\n');
		change(root, 12, '\treturn 30;');
		const stub = createLspStub({ ...REPO_SYMBOLS, errors: { [broken]: 'TimeoutError: tool timed out\nafter 30 s' } });

		const result = await refs(root, stub, ['--changed', 'HEAD', '--json']);

		assert.equal(result.code, 0, result.stderr);
		const { text } = JSON.parse(result.stdout);
		assert.match(text, /^## references apps\/api\/src\/orders\/broken\.ts\nerror: TimeoutError: tool timed out after 30 s$/m);
		assert.match(text, /^## references apps\/api\/src\/orders\/repo\.ts#free$/m);
	});

	test('should print the error instead of no changed symbol when the only changed file cannot be read', async () => {
		const root = project();
		change(root, 12, '\treturn 30;');

		const result = await changed(root, createLspStub({ errors: { [REPO]: 'RuntimeError: server crashed' } }));

		assert.equal(result.stdout, `## references ${REPO}\nerror: RuntimeError: server crashed\n`);
	});

	test('should ask for every symbol of an untracked file', async () => {
		const fresh = 'apps/api/src/orders/fresh.ts';
		const root = project();
		write(root, fresh, 'export function one() {}\nexport function two() {}\n');
		const stub = createLspStub({
			overview: { [fresh]: { Function: ['one', 'two'] } },
			symbols: { [`${fresh}#one`]: [functionSymbol('one', [1, 1])], [`${fresh}#two`]: [functionSymbol('two', [2, 2])] },
		});

		const result = await changed(root, stub);

		assert.deepEqual(headingsOf(result.stdout), [`${fresh}#one`, `${fresh}#two`]);
	});

	test('should ask for each overload of a changed symbol by its own name', async () => {
		const root = project();
		change(root, 12, '\treturn 30;');
		const stub = createLspStub({
			overview: { [REPO]: { Function: ['free', 'free'] } },
			symbols: { [`${REPO}#free`]: [functionSymbol('free[0]', [11, 11]), functionSymbol('free[1]', [12, 13])] },
		});

		const result = await changed(root, stub);

		assert.deepEqual(headingsOf(result.stdout), [`${REPO}#free[1]`]);
	});

	test('should leave out test files, generated files and the run folder', async () => {
		const testFile = 'apps/api/src/orders/repo.test.ts';
		const generated = 'apps/api/src/orders/generated.ts';
		const run = '.agent-runs/scratch.ts';
		const root = project({ files: { '.gitattributes': `${generated} linguist-generated=true\n` } });
		for (const file of [testFile, generated, run]) write(root, file, 'export const built = 1;\n');
		change(root, 3, '\t\treturn 10;');
		const stub = createLspStub(REPO_SYMBOLS);

		await changed(root, stub);

		assert.deepEqual(
			stub.calls('get_symbols_overview').map((call) => call.args.relative_path),
			[REPO],
		);
	});

	test('should skip a changed file the server cannot read and ask for the others', async () => {
		const root = project();
		write(root, 'notes/total.md', 'total\n');
		change(root, 12, '\treturn 30;');
		const unsupported = "ValueError: Cannot extract symbols from file notes/total.md. Active language servers: ['typescript']";
		const stub = createLspStub({ ...REPO_SYMBOLS, errors: { 'notes/total.md': unsupported } });

		const result = await changed(root, stub);

		assert.deepEqual(headingsOf(result.stdout), [`${REPO}#free`]);
		assert.doesNotMatch(result.stdout, /notes\/total\.md/);
	});

	test('should ask for at most 50 symbols and count the rest', async () => {
		const many = 'apps/api/src/orders/many.ts';
		const names = Array.from({ length: 60 }, (_, index) => `f${index}`);
		const root = project();
		write(root, many, names.map((name) => `export function ${name}() {}\n`).join(''));
		const stub = createLspStub({
			overview: { [many]: { Function: names } },
			symbols: Object.fromEntries(names.map((name, index) => [`${many}#${name}`, [functionSymbol(name, [index + 1, index + 1])]])),
		});

		const result = await changed(root, stub);

		assert.equal(headingsOf(result.stdout).length, 50);
		assert.match(result.stdout, /^not asked: 10$/m);
		assert.equal(stub.calls('find_referencing_symbols').length, 50);
	});
});

describe('refs and the language server', () => {
	test('should exit 1 naming the cause and start nothing when lsp is not declared', async () => {
		const stub = createLspStub();
		const root = project({ lsp: null });

		const result = await refs(root, stub, [`${REPO}#free`]);

		assert.match(oneLineCause(result), /lsp is not declared/);
		assert.equal(stub.starts().length, 0);
		assert.equal(existsSync(join(root, RECORD)), false);
	});

	test('should exit 1 naming the command when it is missing', async () => {
		const result = await refs(project(), createLspStub(), [`${REPO}#free`], { env: { HARNESS_LSP_COMMAND: '/nonexistent/uvx' } });

		assert.match(oneLineCause(result), /\/nonexistent\/uvx/);
	});

	for (const [name, mode] of [
		['the server exits before it answers', 'die'],
		['the language server does not start', 'no-language-server'],
	]) {
		test(`should exit 1 with the cause in one line when ${name}`, async () => {
			const root = project();
			const stub = createLspStub({ mode });

			const result = await refs(root, stub, [`${REPO}#free`]);

			oneLineCause(result);
			assert.equal(result.stdout, '');
			await assertStopped(stub.starts()[0].pid);
		});
	}

	test('should name the last line the server wrote when it exits before it answers', async () => {
		const stderr = 'warning: deprecated variable\nhint: Packages were unavailable because the network was disabled.\n\n';

		const result = await refs(project(), createLspStub({ mode: 'die', stderr }), [`${REPO}#free`]);

		assert.match(oneLineCause(result), /: hint: Packages were unavailable because the network was disabled\.$/);
	});

	test('should name the raised error when the server logs after it and exits', async () => {
		const stderr = `Traceback (most recent call last):\n  File "ls_config.py"\nValueError: Unknown language server key: 'foo'\nINFO  2026-01-01 serena.agent:on_shutdown - shutting down ...\n`;

		const result = await refs(project(), createLspStub({ mode: 'die', stderr }), [`${REPO}#free`]);

		const cause = oneLineCause(result);
		assert.match(cause, /Unknown language server key: 'foo'/);
		assert.doesNotMatch(cause, /Traceback/);
	});

	for (const level of ['DEBUG', 'INFO', 'WARNING']) {
		test(`should leave a ${level} log line out of the cause`, async () => {
			const stderr = `hint: no network\n${level} 2026-01-01 serena.agent - shutting down\n`;

			const result = await refs(project(), createLspStub({ mode: 'die', stderr }), [`${REPO}#free`]);

			assert.match(oneLineCause(result), /: hint: no network$/);
		});
	}

	for (const line of ['cannot read INFO file', 'INFOBASE is missing']) {
		test(`should name the last line "${line}" as the cause, since it is no log line`, async () => {
			const stderr = `hint: no network\n${line}\n`;

			const result = await refs(project(), createLspStub({ mode: 'die', stderr }), [`${REPO}#free`]);

			assert.match(oneLineCause(result), new RegExp(`: ${line}$`));
		});
	}

	for (const [raised, after] of [
		['Exception: gopls is not installed', 'shutting down'],
		['ValueError: bad key', 'Error while closing'],
	]) {
		test(`should name "${raised}" as the cause when "${after}" follows it`, async () => {
			const stderr = `${raised}\n${after}\n`;

			const result = await refs(project(), createLspStub({ mode: 'die', stderr }), [`${REPO}#free`]);

			assert.match(oneLineCause(result), new RegExp(`: ${raised}$`));
		});
	}

	test('should leave the instruction of the server out of the cause when it exits at startup', async () => {
		const stderr = 'Exception: gopls is not installed IMPORTANT: Stop, do not attempt workarounds.\n';

		const result = await refs(project(), createLspStub({ mode: 'die', stderr }), [`${REPO}#free`]);

		const cause = oneLineCause(result);
		assert.match(cause, /gopls is not installed$/);
		assert.doesNotMatch(cause, /IMPORTANT|workarounds/);
	});

	test('should leave the instruction of the server out of the cause of a failed call', async () => {
		const result = await refs(project(), createLspStub({ mode: 'no-language-server' }), [`${REPO}#free`]);

		const cause = oneLineCause(result);
		assert.match(cause, /No server binary found/);
		assert.doesNotMatch(cause, /IMPORTANT|workarounds/);
	});

	test('should leave the instruction of the server out of the error of one symbol', async () => {
		const error = 'ValueError: No symbol found\nIMPORTANT: Stop, do not attempt workarounds.';

		const result = await refs(project(), createLspStub({ errors: { [`${REPO}#free`]: error } }), [`${REPO}#free`]);

		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), ['error: ValueError: No symbol found']);
	});

	test('should answer while the server writes much to its error output', async () => {
		const stub = createLspStub({ noise: 100_000, references: { [`${REPO}#free`]: { [USE]: [1] } } });

		const result = await refs(project(), stub, [`${REPO}#free`], { timeoutMs: 20_000 });

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), [`${USE}:1`]);
	});

	for (const index of [1, 10]) {
		test(`should search an overload with index ${index} by the name alone`, async () => {
			const root = project({ files: { [OTHER]: 'free();\n' } });

			const result = await refs(root, createLspStub(), [`${REPO}#free[${index}]`]);

			assert.deepEqual(sectionOf(result.stdout, REPO, `free[${index}]`), [`no use found by LSP; the name appears in 1 files: ${OTHER}`]);
		});
	}

	test('should take the line of the marked use when a context line before it holds a marker', async () => {
		const stub = createLspStub({ before: 'if (a > 5: b)', references: { [`${REPO}#free`]: { [USE]: [7] } } });

		const result = await refs(project(), stub, [`${REPO}#free`]);

		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), [`${USE}:7`]);
	});

	for (const [name, mode] of [
		['never connects', 'mute'],
		['never answers a call', 'hang'],
	]) {
		test(`should stop the server and exit 1 at the time limit when it ${name}`, async () => {
			const stub = createLspStub({ mode });

			const result = await refs(project(), stub, [`${REPO}#free`], { timeoutMs: 2000 });

			assert.match(oneLineCause(result), /time limit/);
			await assertStopped(stub.starts()[0].pid);
		});
	}

	test('should start the pinned Serena on the project with usage reporting off', async () => {
		const root = project();
		const stub = createLspStub();

		await refs(root, stub, [`${REPO}#free`]);

		const [start] = stub.starts();
		assert.deepEqual(start.argv, [
			'--from',
			'serena-agent==2.1.0',
			'serena',
			'start-mcp-server',
			'--context',
			'claude-code',
			'--agent-interface',
			'tools',
			'--project',
			root,
			'--enable-web-dashboard',
			'false',
			'--open-web-dashboard',
			'false',
		]);
		assert.equal(start.reporting, 'false');
	});

	test('should write the state of Serena under the home cache and nothing in the project', async () => {
		const root = project({ lsp: { languages: ['typescript', 'python'] }, runs: false });
		const stub = createLspStub();

		await refs(root, stub, [`${REPO}#free`]);

		const serenaHome = stub.starts()[0].serenaHome;
		assert.equal(dirname(serenaHome), join(stub.home, '.cache', 'agent-factory', 'lsp'));
		const config = parseYaml(read(serenaHome, 'serena_config.yml'));
		assert.deepEqual(config.projects, []);
		assert.ok(config.project_serena_folder_location.startsWith(serenaHome), config.project_serena_folder_location);
		const settings = parseYaml(read(config.project_serena_folder_location, 'project.yml'));
		assert.deepEqual(settings.language_servers, ['typescript', 'python']);
		assert.equal(settings.read_only, true);
		assert.deepEqual(settings.ignored_paths, ['.agent-factory/', '.claude/', '.codex/']);
		assert.equal(git(root, 'status', '--porcelain', '--untracked-files=all'), '');
		assert.equal(existsSync(join(root, '.serena')), false);
	});

	test('should keep serena_config.yml and write project.yml again on the next call', async () => {
		const root = project();
		const stub = createLspStub();
		await refs(root, stub, [`${REPO}#free`]);
		const serenaHome = stub.starts()[0].serenaHome;
		const configFile = join(serenaHome, 'serena_config.yml');
		const settingsFile = join(parseYaml(readFileSync(configFile, 'utf8')).project_serena_folder_location, 'project.yml');
		writeFileSync(configFile, `${readFileSync(configFile, 'utf8')}kept: true\n`);
		rmSync(settingsFile);

		await refs(root, stub, [`${REPO}#free`]);

		assert.equal(parseYaml(readFileSync(configFile, 'utf8')).kept, true);
		assert.ok(existsSync(settingsFile));
		assert.deepEqual(readdirSync(join(stub.home, '.cache', 'agent-factory', 'lsp')).length, 1);
	});
});

describe('the record of each call', () => {
	test('should append the counts of the call, with the files the import search does not list as new', async () => {
		const root = project({ files: { [USE]: "import { free } from './repo';\n\nfree();\n", [OTHER]: 'free();\n' } });
		const stub = createLspStub({ references: { [`${REPO}#free`]: { [USE]: [1, 3], [OTHER]: [1] } } });

		await refs(root, stub, [`${REPO}#free`, `${REPO}#Repo`]);
		await refs(root, stub, [`${REPO}#free`]);

		const records = recordsOf(root);
		assert.equal(records.length, 2);
		const [{ ms, ...first }] = records;
		assert.deepEqual(first, { form: 'symbols', symbols: 2, references: 3, newFiles: 1, empty: 1, ok: true });
		assert.ok(Number.isInteger(ms) && ms >= 0, `${ms}`);
	});

	test('should record the changed form and a failed call', async () => {
		const root = project();
		change(root, 12, '\treturn 30;');

		await refs(root, createLspStub(REPO_SYMBOLS), ['--changed', 'HEAD']);
		await refs(root, createLspStub({ mode: 'die' }), ['--changed', 'HEAD']);

		assert.deepEqual(
			recordsOf(root).map(({ form, symbols, ok }) => ({ form, symbols, ok })),
			[
				{ form: 'changed', symbols: 1, ok: true },
				{ form: 'changed', symbols: 0, ok: false },
			],
		);
	});

	const unwritableProject = () => {
		const root = project();
		mkdirSync(join(root, RECORD));
		return root;
	};

	test('should exit 0 with the answer when the record cannot be written', async () => {
		const root = unwritableProject();
		change(root, 12, '\treturn 30;');
		const stub = createLspStub({ ...REPO_SYMBOLS, references: { [`${REPO}#free`]: { [USE]: [1] } } });

		const result = await refs(root, stub, ['--changed', 'HEAD', '--json']);

		assert.equal(result.code, 0, result.stderr);
		assert.deepEqual(sectionOf(JSON.parse(result.stdout).text, REPO, 'free'), [`${USE}:1`]);
	});

	test('should exit 0 with the answer when the import search of the record fails', () => {
		const root = project();
		const shim = createTempDir('af-git-shim');
		const git = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
		const script = `#!/bin/sh\ncase " $* " in *" grep "*) exit 2 ;; esac\nexec '${git}' "$@"\n`;
		writeFileSync(join(shim, 'git'), script, { mode: 0o755 });
		const stub = createLspStub({ references: { [`${REPO}#free`]: { [USE]: [1] } } });
		const env = { ...process.env, ...stub.env, PATH: `${shim}:${process.env.PATH}` };

		const result = spawnSync(process.execPath, [join(PACKAGE_DIR, 'scripts', 'refs.ts'), `${REPO}#free`], { cwd: root, env, encoding: 'utf8' });

		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(sectionOf(result.stdout, REPO, 'free'), [`${USE}:1`]);
	});

	test('should keep the cause of a failed call when the record cannot be written', async () => {
		const stderr = 'ValueError: bad key\n';

		const result = await refs(unwritableProject(), createLspStub({ mode: 'die', stderr }), [`${REPO}#free`]);

		assert.match(oneLineCause(result), /: ValueError: bad key$/);
	});

	test('should search the importing files once for all the symbols of one file', () => {
		const root = project();
		const shim = createTempDir('af-git-shim');
		const log = join(shim, 'git.log');
		const git = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
		writeFileSync(join(shim, 'git'), `#!/bin/sh\necho "$@" >> '${log}'\nexec '${git}' "$@"\n`, { mode: 0o755 });
		const uses = { [USE]: [1] };
		const stub = createLspStub({ references: { [`${REPO}#free`]: uses, [`${REPO}#Repo`]: uses, [`${REPO}#Repo/save`]: uses } });
		const grepsFor = (...symbols) => {
			writeFileSync(log, '');
			const env = { ...process.env, ...stub.env, PATH: `${shim}:${process.env.PATH}` };
			const args = symbols.map((symbol) => `${REPO}#${symbol}`);
			const result = spawnSync(process.execPath, [join(PACKAGE_DIR, 'scripts', 'refs.ts'), ...args], { cwd: root, env, encoding: 'utf8' });
			assert.equal(result.status, 0, result.stderr);
			return readFileSync(log, 'utf8')
				.split('\n')
				.filter((line) => line.split(' ').includes('grep')).length;
		};

		const one = grepsFor('free');

		assert.ok(one > 0);
		assert.equal(grepsFor('free', 'Repo', 'Repo/save'), one);
	});

	test('should record nothing when the project has no run folder', async () => {
		const root = project({ runs: false });

		const result = await refs(root, createLspStub(), [`${REPO}#free`]);

		assert.equal(result.code, 0, result.stderr);
		assert.equal(existsSync(join(root, '.agent-runs')), false);
	});
});
