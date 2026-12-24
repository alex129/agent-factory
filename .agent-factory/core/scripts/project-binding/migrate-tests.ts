import { type Document, isMap, isSeq, type Scalar, visit, type YAMLMap, type YAMLSeq } from 'yaml';
import { isPlainObject } from '../plain-object.ts';
import { kindProblems } from './leftover-test-keys.ts';
import { MissingProjectKeyError, resolveProjectKey } from './project-keys.ts';
import { resolveBindingReferences } from './references.ts';
import { type Replacement, rewriteReferences } from './rewrite-references.ts';
import { UNIT_TEST_ID } from './test-declarations.ts';
import { keyNameOf } from './yaml-nodes.ts';

type Fields = Record<string, unknown>;

type EnvironmentPlan = {
	index: number;
	id: string;
	label: string;
	globs: string[];
	gatePositions: number[];
	testCommand: string | undefined;
	checks: string[];
	projects: unknown;
	dropped: [string, unknown][];
};

export type TestsConversion = { rewrite: Replacement };

const recordOf = (value: unknown): Fields => (isPlainObject(value) ? value : {});
const listOf = <T = unknown>(value: unknown) => (Array.isArray(value) ? (value as T[]) : []);

function literalPrefix(glob: string) {
	const wildcard = glob.search(/[*?[{]/);
	return wildcard < 0 ? glob : glob.slice(0, wildcard);
}

function canMatchUnder(glob: string, path: string) {
	const prefix = literalPrefix(glob);
	const folder = path.replace(/^\.(\/|$)/, '');
	return prefix.startsWith(folder) || folder.startsWith(prefix);
}

function hasOldTests(binding: Fields) {
	const tests = recordOf(binding.tests);
	const environments = listOf(binding.environments).map(recordOf);
	return (
		'test_commands' in binding ||
		'unit' in tests ||
		'kinds' in tests ||
		environments.some((environment) => 'test_command' in environment || isPlainObject(environment.tests))
	);
}

function resolvedOrNothing(binding: Fields) {
	try {
		return resolveBindingReferences(binding);
	} catch {
		return undefined;
	}
}

function environmentPlan(environment: Fields, index: number, unitGlobs: string[]): EnvironmentPlan {
	const paths = listOf<string>(environment.paths);
	const checks = listOf<string>(environment.checks);
	const testCommand = typeof environment.test_command === 'string' ? environment.test_command : undefined;
	const globs = unitGlobs.filter((glob) => paths.some((path) => canMatchUnder(glob, path)));
	const { unit_projects: projects, ...dropped } = recordOf(environment.tests);
	return {
		index,
		id: String(environment.id),
		label: `environments[${environment.id ?? index}]`,
		globs,
		gatePositions: checks.flatMap((check, position) => (check === testCommand ? [position] : [])),
		testCommand,
		checks,
		projects,
		dropped: Object.entries(dropped),
	};
}

const runsInGate = (plan: EnvironmentPlan) => plan.globs.length > 0 && plan.gatePositions.length > 0;

function isAbsentProjects(projects: unknown) {
	return projects === undefined || (Array.isArray(projects) && projects.length === 0);
}

function printEnvironment(plan: EnvironmentPlan, changes: string[]) {
	const { label } = plan;
	for (const [key, value] of plan.dropped) changes.push(`removed ${label}.tests.${key} (its value was ${JSON.stringify(value)})`);
	if (plan.globs.length === 0 && !isAbsentProjects(plan.projects)) {
		changes.push(`removed ${label}.tests.unit_projects (its value was ${JSON.stringify(plan.projects)})`);
	}
	if (plan.testCommand === undefined) return;
	if (plan.gatePositions.length === 0) {
		changes.push(`removed ${label}.test_command (no gate ran it): ${plan.testCommand}`);
		return;
	}
	changes.push(`removed ${label}.test_command`);
	if (runsInGate(plan) && plan.gatePositions[0] < plan.checks.length - 1) {
		changes.push(`${label}: ${plan.testCommand} now runs last, after the checks`);
	}
}

type UnitSource = { testCommand: unknown; runFile: unknown };

function unitNode(doc: Document, plan: EnvironmentPlan, source: UnitSource) {
	const unit = {
		id: UNIT_TEST_ID,
		files: plan.globs,
		...(runsInGate(plan) ? { run: source.testCommand } : {}),
		run_file: source.runFile,
		...(plan.projects === undefined ? {} : { unit_projects: plan.projects }),
	};
	return doc.createNode(unit);
}

function movedKind(doc: Document, kind: YAMLMap) {
	kind.delete('environment');
	const run = kind.items.find((pair) => keyNameOf(pair.key) === 'run');
	if (run !== undefined) run.key = doc.createNode('run_file');
	return kind;
}

function convertEnvironment(doc: Document, plan: EnvironmentPlan, kinds: { environment: string; node: YAMLMap }[], changes: string[]) {
	const environment = doc.getIn(['environments', plan.index], true) as YAMLMap;
	const source = { testCommand: environment.toJSON().test_command, runFile: doc.getIn(['tests', 'unit', 'run_file']) };
	const existing = environment.get('tests', true);
	const tests = isSeq(existing) ? existing : (doc.createNode([]) as YAMLSeq);
	if (plan.globs.length > 0) {
		tests.add(unitNode(doc, plan, source));
		const checks = environment.get('checks', true);
		if (isSeq(checks)) for (const position of [...plan.gatePositions].reverse()) checks.delete(position);
	}
	for (const kind of kinds) if (kind.environment === plan.id) tests.add(movedKind(doc, kind.node));
	environment.set('tests', tests);
	environment.delete('test_command');
	printEnvironment(plan, changes);
}

function kindReplacement(path: string[], environmentOfKind: Map<string, string>) {
	const [id, field, ...rest] = path;
	const environment = environmentOfKind.get(id);
	if (environment === undefined || field === undefined || field === 'environment') return undefined;
	const renamed = field === 'run' ? 'run_file' : field;
	return `{{project:${['environments', environment, 'tests', id, renamed, ...rest].join('.')}}}`;
}

function replacementOf(resolved: Fields, plans: EnvironmentPlan[]): Replacement {
	const planOf = new Map(plans.map((plan) => [plan.id, plan]));
	const environmentOfKind = new Map(
		listOf(recordOf(resolved.tests).kinds)
			.map((kind): [string, string] => [String(recordOf(kind).id), String(recordOf(kind).environment)])
			.reverse(),
	);
	const literal = (dottedKey: string) => {
		try {
			return resolveProjectKey(resolved, dottedKey);
		} catch (error) {
			if (error instanceof MissingProjectKeyError) return undefined;
			throw error;
		}
	};
	const testCommandKey = /^environments\.([^.]+)\.test_command$/;
	const projectsKey = /^environments\.([^.]+)\.tests\.unit_projects$/;
	const environmentReplacement = (dottedKey: string) => {
		const command = planOf.get(testCommandKey.exec(dottedKey)?.[1] ?? '');
		if (command !== undefined) return runsInGate(command) ? `{{project:environments.${command.id}.tests.unit.run}}` : literal(dottedKey);
		const projects = planOf.get(projectsKey.exec(dottedKey)?.[1] ?? '');
		if (projects === undefined) return undefined;
		return projects.globs.length > 0 ? `{{project:environments.${projects.id}.tests.unit.unit_projects}}` : literal(dottedKey);
	};
	return (dottedKey) => {
		const replaced = environmentReplacement(dottedKey);
		if (replaced !== undefined) return replaced;
		if (dottedKey.startsWith('tests.kinds.')) {
			return kindReplacement(dottedKey.split('.').slice(2), environmentOfKind) ?? literal(dottedKey);
		}
		return dottedKey.startsWith('tests.unit.') ? literal(dottedKey) : undefined;
	};
}

function harnessCommands(resolved: Fields) {
	const { harness } = recordOf(recordOf(resolved.tests).verification);
	const lint = recordOf(resolved.ci).lint_files;
	if (typeof harness !== 'string') return [];
	return typeof lint === 'string' ? [harness, lint.replace('<file> <file> …', 'harness scripts')] : [harness];
}

function removeTestCommands(doc: Document, resolved: Fields, plans: EnvironmentPlan[], changes: string[]) {
	const gates = new Set([
		...plans.flatMap((plan) => [...plan.checks, ...(runsInGate(plan) ? [plan.testCommand] : [])]),
		...harnessCommands(resolved),
	]);
	for (const entry of listOf(resolved.test_commands).map(recordOf)) {
		if (!gates.has(String(entry.command))) changes.push(`removed test_commands "${entry.label}" (no gate runs it): ${entry.command}`);
	}
	if (doc.has('test_commands')) {
		doc.delete('test_commands');
		changes.push('removed test_commands');
	}
}

function kindNodes(doc: Document, resolved: Fields) {
	const kinds = doc.getIn(['tests', 'kinds'], true);
	if (!isSeq(kinds)) return [];
	const declared = listOf(recordOf(resolved.tests).kinds).map(recordOf);
	return kinds.items.flatMap((node, index) => (isMap(node) ? [{ environment: String(declared[index].environment), node }] : []));
}

function convertible(resolved: Fields) {
	const environmentIds = listOf(resolved.environments).map((environment) => recordOf(environment).id);
	return environmentIds.length > 0 && kindProblems(recordOf(resolved.tests).kinds, environmentIds).length === 0;
}

function inlineAliases(doc: Document) {
	visit(doc, {
		Alias(_, alias) {
			const copy = (alias.resolve(doc) as Scalar).clone() as Scalar;
			copy.anchor = undefined;
			return copy;
		},
	});
}

type Moved = { plans: EnvironmentPlan[]; kinds: number };

function moveTestSections(doc: Document, resolved: Fields, { plans, kinds }: Moved, changes: string[]) {
	const tests = doc.get('tests', true);
	if (!isMap(tests)) return;
	const { files, run_file: runFile } = recordOf(recordOf(resolved.tests).unit);
	const taken = new Set(plans.flatMap((plan) => plan.globs));
	for (const glob of listOf<string>(files)) {
		if (!taken.has(glob)) changes.push(`removed tests.unit.files "${glob}" (matches no environment)`);
	}
	if (taken.size === 0 && runFile !== undefined) changes.push(`removed tests.unit.run_file (no environment gets a unit entry): ${runFile}`);
	for (const [key, moved] of [
		['unit', taken.size],
		['kinds', kinds],
	] as const) {
		if (!tests.has(key)) continue;
		tests.delete(key);
		changes.push(moved > 0 ? `moved tests.${key} -> environments[].tests` : `removed tests.${key}`);
	}
}

export function convertTestDeclarations(doc: Document, changes: string[]): TestsConversion | undefined {
	const binding = recordOf(doc.toJS());
	if (!hasOldTests(binding) || !listOf(binding.environments).every(isPlainObject)) return undefined;
	const resolved = resolvedOrNothing(binding);
	if (resolved === undefined || !convertible(resolved)) return undefined;
	const unitGlobs = listOf<string>(recordOf(recordOf(resolved.tests).unit).files);
	const plans = listOf(resolved.environments).map((environment, index) => environmentPlan(recordOf(environment), index, unitGlobs));
	const rewrite = replacementOf(resolved, plans);
	inlineAliases(doc);
	rewriteReferences(doc, rewrite, changes);
	const kinds = kindNodes(doc, resolved);
	for (const plan of plans) convertEnvironment(doc, plan, kinds, changes);
	removeTestCommands(doc, resolved, plans, changes);
	moveTestSections(doc, resolved, { plans, kinds: kinds.length }, changes);
	return { rewrite };
}
