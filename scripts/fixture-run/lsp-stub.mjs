import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createTempDir } from '../fixture-project.mjs';

const SERVER = join(dirname(fileURLToPath(import.meta.url)), 'lsp-stub-server.mjs');

export function createLspStub(scenario = {}) {
	const directory = createTempDir('af-lsp');
	const home = createTempDir('af-home');
	const command = join(directory, 'uvx');
	const scenarioFile = join(directory, 'scenario.json');
	const log = join(directory, 'log.jsonl');
	writeFileSync(command, `#!/usr/bin/env node\nimport(${JSON.stringify(pathToFileURL(SERVER).href)});\n`);
	chmodSync(command, 0o755);
	writeFileSync(scenarioFile, JSON.stringify(scenario));
	const entries = () =>
		existsSync(log)
			? readFileSync(log, 'utf8')
					.split('\n')
					.filter(Boolean)
					.map((line) => JSON.parse(line))
			: [];
	return {
		home,
		env: { HOME: home, HARNESS_LSP_COMMAND: command, STUB_LSP_SCENARIO: scenarioFile, STUB_LSP_LOG: log },
		starts: () => entries().filter((entry) => entry.event === 'start'),
		calls: (tool) => entries().filter((entry) => entry.event === 'call' && (tool === undefined || entry.tool === tool)),
	};
}

export const classSymbol = (name, [start, end], methods = []) => ({
	name_path: name,
	kind: 'Class',
	body_location: { start_line: start - 1, end_line: end - 1 },
	children: { Method: methods.map(([method, [from, to]]) => ({ name: method, body_location: { start_line: from - 1, end_line: to - 1 } })) },
});

export const functionSymbol = (name, [start, end]) => ({
	name_path: name,
	kind: 'Function',
	body_location: { start_line: start - 1, end_line: end - 1 },
});

const located = ([start, end]) => ({ start_line: start - 1, end_line: end - 1 });

export const namespaceSymbol = (name, lines, classes) => ({
	name_path: name,
	kind: 'Module',
	body_location: located(lines),
	children: {
		Class: classes.map(([className, classLines, methods]) => ({
			name: className,
			body_location: located(classLines),
			children: { Method: methods.map(([method, methodLines]) => ({ name: method, body_location: located(methodLines) })) },
		})),
	},
});
