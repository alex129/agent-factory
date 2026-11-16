import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	mappingScalarList,
	mappingScalars,
	PROJECT_BINDING_FILE,
	sequenceItemNestedScalarLists,
	sequenceItemNestedScalars,
	sequenceItemScalarLists,
	sequenceItemScalars,
} from '../../scripts/binding-text-reader.mjs';

const FAILURE_STATUS = 1;
const USAGE_STATUS = 2;
const INTEGRATION_KIND = 'integration';
const E2E_KIND = 'e2e';

const declared = (values) => values.filter((value) => value !== null);

function burnInKindOf(integration, burnIn) {
	if (burnIn === null) return null;
	return integration === null ? E2E_KIND : INTEGRATION_KIND;
}

function burnInKinds(text) {
	const ids = environmentIds(text);
	const integration = sequenceItemNestedScalars(text, 'environments', ['verification', 'integration']);
	const burnIn = sequenceItemNestedScalars(text, 'environments', ['verification', 'burn_in']);
	return ids.flatMap((id, index) => {
		const kind = burnInKindOf(integration[index], burnIn[index]);
		return kind === null ? [] : [`${id} ${kind}`];
	});
}

function environmentIds(text) {
	return sequenceItemScalars(text, 'environments', ['id']).map(({ id }) => id);
}

function fileRuns(text) {
	const ids = environmentIds(text);
	const integration = sequenceItemNestedScalars(text, 'environments', ['verification', 'integration']);
	const e2e = sequenceItemNestedScalars(text, 'environments', ['verification', 'e2e']);
	const burnIn = sequenceItemNestedScalars(text, 'environments', ['verification', 'burn_in']);
	return ids.flatMap((id, index) => {
		const burnInKind = burnInKindOf(integration[index], burnIn[index]);
		return [
			...(integration[index] === null ? [] : [`${id} ${INTEGRATION_KIND} ${integration[index]}`]),
			...(e2e[index] === null ? [] : [`${id} ${E2E_KIND} ${e2e[index]}`]),
			...(burnInKind === null ? [] : [`${id} ${burnInKind} ${burnIn[index]}`]),
		];
	});
}

function testFiles(text) {
	const ids = environmentIds(text);
	const globsOf = (kind) => sequenceItemNestedScalarLists(text, 'environments', ['tests', `${kind}_files`]);
	const integration = globsOf(INTEGRATION_KIND);
	const e2e = globsOf(E2E_KIND);
	return ids.flatMap((id, index) => [
		...integration[index].map((glob) => `${id} ${INTEGRATION_KIND} ${glob}`),
		...e2e[index].map((glob) => `${id} ${E2E_KIND} ${glob}`),
	]);
}

const KEY_READERS = {
	'code.roots': (text) => mappingScalarList(text, 'code', 'roots'),
	'graph.unpack': (text) => [mappingScalars(text, 'graph', ['unpack']).unpack],
	'graph.install': (text) => [mappingScalars(text, 'graph', ['install']).install],
	'graph.install_fallback': (text) => [mappingScalars(text, 'graph', ['install_fallback']).install_fallback],
	'environments.verification.integration': (text) => declared(sequenceItemNestedScalars(text, 'environments', ['verification', 'integration'])),
	'environments.scoped_checks': (text) => sequenceItemScalarLists(text, 'environments', 'scoped_checks').flat(),
	'environments.burn_in_kinds': burnInKinds,
	'environments.file_runs': fileRuns,
	'environments.test_files': testFiles,
	'ci.format_files': (text) => [mappingScalars(text, 'ci', ['format_files']).format_files],
	'ci.lint_files': (text) => [mappingScalars(text, 'ci', ['lint_files']).lint_files],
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
