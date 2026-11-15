import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mappingScalarList, mappingScalars, PROJECT_BINDING_FILE, sequenceItemNestedScalars } from '../../scripts/binding-text-reader.mjs';

const FAILURE_STATUS = 1;
const USAGE_STATUS = 2;

const KEY_READERS = {
	'code.roots': (text) => mappingScalarList(text, 'code', 'roots'),
	'graph.unpack': (text) => [mappingScalars(text, 'graph', ['unpack']).unpack],
	'graph.install': (text) => [mappingScalars(text, 'graph', ['install']).install],
	'graph.install_fallback': (text) => [mappingScalars(text, 'graph', ['install_fallback']).install_fallback],
	'environments.verification.integration': (text) =>
		sequenceItemNestedScalars(text, 'environments', ['verification', 'integration']).filter((value) => value !== null),
};

function valuesOf(text, key) {
	try {
		return KEY_READERS[key](text);
	} catch {
		return null;
	}
}

function run([root, ...keys]) {
	if (root === undefined || keys.length === 0 || keys.some((key) => !(key in KEY_READERS))) return USAGE_STATUS;
	let text;
	try {
		text = readFileSync(join(root, PROJECT_BINDING_FILE), 'utf8');
	} catch {
		return FAILURE_STATUS;
	}
	let status = 0;
	for (const key of keys) {
		const values = valuesOf(text, key);
		if (values === null) {
			status = FAILURE_STATUS;
			continue;
		}
		for (const value of values) process.stdout.write(`${value}\n`);
	}
	return status;
}

process.exitCode = run(process.argv.slice(2));
