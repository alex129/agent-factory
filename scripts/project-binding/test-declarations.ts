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
	captures?: boolean;
	in_session?: boolean;
};

export type TestedEnvironment = { id: string; checks?: string[]; tests: EnvironmentTest[] };

export type UnitTests = { environment: string; files: string[]; run?: string; run_file: string; unit_projects?: string[] };

export type DeclaredTestKind = {
	id: string;
	environment: string;
	files: string[];
	skill: string;
	run_file: string;
	dir?: string;
	before?: string[];
	checks?: string[];
	captures: boolean;
	in_session: boolean;
};

export function gateCommands(_environment: Pick<TestedEnvironment, 'checks' | 'tests'>): string[] {
	throw new Error('not implemented: gateCommands');
}

export function unitTests(_binding: { environments: TestedEnvironment[] }): UnitTests[] {
	throw new Error('not implemented: unitTests');
}

export function testKinds(_binding: { environments: TestedEnvironment[] }): DeclaredTestKind[] {
	throw new Error('not implemented: testKinds');
}
