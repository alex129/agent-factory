import { posix } from 'node:path';
import { Refusal } from '../run-state/refusal.ts';
import { environment, environmentsOf } from './environments.ts';
import { designReference, has, read } from './io.ts';
import { envOfTest } from './listed-tests.ts';
import { designIndex, digestOf, PLAN } from './paths.ts';
import type { Entry, EnvPlan, Plan, Run } from './types.ts';

const RISKS = ['normal', 'high'];
export const PLAN_BLOCK = /^```json plan\n([\s\S]*?)\n```/m;

export function boardCount(run: Run, change: string): number {
	return read(run, designIndex(change))
		.split('\n')
		.filter((line) => /\.png\b/.test(line)).length;
}

function refuse(cause: string): never {
	throw new Refusal(`${PLAN}: ${cause}; fix the json plan block of that file`);
}

function parsedPlan(text: string): Plan {
	const block = text.replace(/\r/g, '').match(PLAN_BLOCK)?.[1];
	if (block === undefined) refuse('no ```json plan block');
	try {
		return JSON.parse(block);
	} catch (error) {
		return refuse(`the plan block is not valid JSON (${(error as Error).message})`);
	}
}

function checkEnvPlan(entry: Entry, env: EnvPlan, known: string[]) {
	if (!known.includes(env.env)) refuse(`unknown environment "${env.env}" in entry ${entry.id}`);
	for (const batch of env.green ?? []) {
		if (!Array.isArray(batch.tasks) || batch.tasks.length === 0) refuse(`a green batch of entry ${entry.id} has no task`);
		if (!RISKS.includes(batch.risk)) refuse(`risk "${batch.risk}" of entry ${entry.id} is not one of ${RISKS.join('|')}`);
	}
}

const isRepositoryFile = (run: Run, file: unknown) =>
	typeof file === 'string' && !posix.isAbsolute(file) && !file.startsWith('../') && posix.normalize(file) === file && has(run, file);

function checkProtectedTests(run: Run, entry: Entry, { protectedTests = [] }: EnvPlan) {
	const where = `protectedTests of entry ${entry.id}`;
	if (!Array.isArray(protectedTests)) refuse(`${where} is not a list of files`);
	for (const file of protectedTests) {
		if (!isRepositoryFile(run, file)) refuse(`${where}: ${file} is not an existing repo-relative file`);
		if (envOfTest(run, file) === undefined) refuse(`${where}: ${file} is a file of a test kind or matches no unit test glob of any environment`);
	}
}

function checkEntry(entry: Entry, known: string[]) {
	for (const key of ['id', 'type', 'scope', 'summary'] as const) if (!entry[key]) refuse(`an entry has no ${key}`);
	if (!Array.isArray(entry.envs) || entry.envs.length === 0) refuse(`entry ${entry.id} has no env`);
	for (const env of entry.envs) checkEnvPlan(entry, env, known);
}

function checkDesignSections(run: Run, envs: EnvPlan[]) {
	const packed = boardCount(run, run.change) > 0;
	const unbacked = environmentsOf(run.binding)
		.filter((entry) => entry.ui !== undefined && designReference(run, entry.id))
		.find((entry) => !(packed && envs.some((env) => env.env === entry.id && env.ui === true)));
	if (unbacked)
		throw new Refusal(
			`${digestOf('none', unbacked.id)}: it has a ## Design reference section, but no entry of that environment has "ui": true with a .png in ${designIndex(run.change)}: follow steps/design.md, or remove the section when the issue has no design`,
		);
}

function checkDesign(run: Run, plan: Plan) {
	const envs = plan.entries.flatMap((entry) => entry.envs);
	const unsaid = envs.find((env) => environment(run, env.env)?.ui !== undefined && typeof env.ui !== 'boolean');
	if (unsaid) refuse(`ui of environment "${unsaid.env}" is not true or false`);
	checkDesignSections(run, envs);
	if (envs.some((env) => env.ui === true) && boardCount(run, run.change) === 0)
		throw new Refusal(
			`${PLAN}: it says there is a design, but ${designIndex(run.change)} names no .png: build the design pack as steps/design.md says`,
		);
}

export function readPlan(run: Run): Plan {
	const plan = parsedPlan(read(run, PLAN));
	const known = environmentsOf(run.binding).map((entry) => entry.id);
	if (!Array.isArray(plan?.entries) || plan.entries.length === 0) refuse('the plan has no entry');
	for (const id of plan.environments ?? []) if (!known.includes(id)) refuse(`unknown environment "${id}"`);
	for (const entry of plan.entries) checkEntry(entry, known);
	for (const entry of plan.entries) for (const env of entry.envs) checkProtectedTests(run, entry, env);
	checkDesign(run, plan);
	return plan;
}

export const planEnvs = (run: Run, id: string) => (run.plan?.entries ?? []).flatMap((entry) => entry.envs.filter((env) => env.env === id));

export const requiredPlan = (run: Run) => run.plan as Plan;

export const lastEntry = (run: Run) => requiredPlan(run).entries.at(-1) as Entry;
