import { isPlainObject } from '../plain-object.ts';
import { bindingError, childPath, hintedProblem, itemPath } from './key-paths.ts';
import { retiredKeyHint } from './retired-keys.ts';
import { UNIT_TEST_ID } from './test-declarations.ts';

function unknownKey(keyPath: string, hintKey: string) {
	return bindingError(keyPath, hintedProblem('is not a known key', retiredKeyHint(hintKey))).message;
}

function environmentRecords(binding: Record<string, unknown>) {
	const environments: unknown[] = Array.isArray(binding.environments) ? binding.environments : [];
	return environments.map((environment, index) => ({
		record: isPlainObject(environment) ? environment : {},
		path: itemPath('environments', environment, index, 'id'),
	}));
}

function mappedTestKeys(binding: Record<string, unknown>) {
	return environmentRecords(binding).flatMap(({ record, path }) =>
		Object.keys(isPlainObject(record.tests) ? record.tests : {}).map((key) =>
			unknownKey(childPath(childPath(path, 'tests'), key), `environments[].tests.${key}`),
		),
	);
}

export function kindProblems(kinds: unknown, environmentIds: unknown[]) {
	if (!Array.isArray(kinds)) return [];
	return kinds.flatMap((kind: unknown, index) => {
		if (!isPlainObject(kind)) return [];
		const path = itemPath('tests.kinds', kind, index, 'id');
		const problems: string[] = [];
		if (kind.id === UNIT_TEST_ID) {
			problems.push(bindingError(`${path}.id`, `\`${UNIT_TEST_ID}\` is reserved for the tests written first: rename the kind`).message);
		}
		if (!environmentIds.includes(kind.environment)) {
			problems.push(bindingError(`${path}.environment`, `names "${kind.environment}", which no environment declares`).message);
		}
		return problems;
	});
}

export function leftoverTestKeyProblems(binding: Record<string, unknown>) {
	const topLevel = Object.hasOwn(binding, 'test_commands') ? [unknownKey('test_commands', 'test_commands')] : [];
	const tests = isPlainObject(binding.tests) ? binding.tests : {};
	const environmentIds = environmentRecords(binding).map(({ record }) => record.id);
	return [...topLevel, ...mappedTestKeys(binding), ...kindProblems(tests.kinds, environmentIds)];
}
