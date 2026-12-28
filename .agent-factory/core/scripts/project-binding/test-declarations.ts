import { posix } from 'node:path';

export const UNIT_TEST_ID = 'unit';

export type EnvironmentTest = {
	id: string;
	files: string[];
	run?: string;
	run_file: string;
	unit_projects?: string[];
	skill?: string;
	dir?: string;
	before?: string[];
	checks?: string[];
	ready?: string;
	captures?: boolean;
	in_session?: boolean;
};

export type TestedEnvironment = { id: string; checks?: string[]; tests: EnvironmentTest[] };

export type UnitTests = { environment: string; files: string[]; run?: string; run_file: string; unit_projects?: string[]; dir?: string };

export type DeclaredTestKind = {
	id: string;
	environment: string;
	files: string[];
	skill: string;
	run_file: string;
	dir?: string;
	before?: string[];
	checks?: string[];
	ready?: string;
	captures: boolean;
	in_session: boolean;
};

export function unitTestOf(environment: Pick<TestedEnvironment, 'tests'>) {
	return environment.tests.find((test) => test.id === UNIT_TEST_ID);
}

export function underKindGlobs(environment: Pick<TestedEnvironment, 'tests'>, file: string) {
	return environment.tests.some((test) => test.id !== UNIT_TEST_ID && test.files.some((glob) => posix.matchesGlob(file, glob)));
}

export function gateCommands(environment: Pick<TestedEnvironment, 'checks' | 'tests'>): string[] {
	const run = unitTestOf(environment)?.run;
	return [...(environment.checks ?? []), ...(run === undefined ? [] : [run])];
}

export function unitTests(binding: { environments: TestedEnvironment[] }): UnitTests[] {
	return binding.environments.flatMap((environment) => {
		const unit = unitTestOf(environment);
		if (unit === undefined) return [];
		const { id: _id, ...declared } = unit;
		return [{ environment: environment.id, ...declared }];
	});
}

export function testKinds(binding: { environments: TestedEnvironment[] }): DeclaredTestKind[] {
	return binding.environments.flatMap((environment) =>
		environment.tests
			.filter((test) => test.id !== UNIT_TEST_ID)
			.map((test) => ({ ...(test as Omit<DeclaredTestKind, 'environment'>), environment: environment.id })),
	);
}
