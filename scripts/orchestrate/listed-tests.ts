import { posix } from 'node:path';
import { environmentsWithHarness } from '../build/harness-environment.ts';
import { type ProjectBinding, underKindGlobs, unitTestOf } from '../project-binding.ts';
import { RUNS } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { environmentOfFile, unique } from './environments.ts';
import { has, metrics, read } from './io.ts';
import { answerFile } from './paths.ts';
import type { Run } from './types.ts';

export const BLAST_TESTS = `${RUNS}/blast_tests.md`;

export const inReview = (run: Run) => /^round 1 first start /m.test(metrics(run));

const testedEnvironments = (run: Run) => environmentsWithHarness(run.binding as unknown as ProjectBinding);

export function unitOf(run: Run, id: string) {
	const environment = testedEnvironments(run).find((entry) => entry.id === id);
	return environment && unitTestOf(environment);
}

export const testedUnits = (run: Run) =>
	testedEnvironments(run).flatMap((environment) => {
		const unit = unitTestOf(environment);
		return unit ? [{ id: environment.id, checks: environment.checks, unit }] : [];
	});

export const isKindFile = (run: Run, file: string) => testedEnvironments(run).some((environment) => underKindGlobs(environment, file));

export function envOfTest(run: Run, file: string): string | undefined {
	if (isKindFile(run, file)) return undefined;
	const matching = testedEnvironments(run)
		.filter((environment) => unitTestOf(environment)?.files.some((glob) => posix.matchesGlob(file, glob)))
		.map((environment) => environment.id);
	const own = environmentOfFile(run, file);
	return own !== undefined && matching.includes(own) ? own : matching[0];
}

const itemsOf = (text: string) =>
	text
		.split('\n')
		.map((line) =>
			line
				.replace(/^\s*-\s+/, '')
				.replaceAll('`', '')
				.trim(),
		)
		.filter(Boolean);

function refuse(cause: string): never {
	throw new Refusal(`${answerFile('blast')}: ${cause}; fix its ## Tests section`);
}

function checkListed(run: Run, file: string) {
	if (!has(run, file)) refuse(`${file} does not exist`);
	if (envOfTest(run, file) === undefined) refuse(`${file} is a file of a test kind or matches no unit test glob of any environment`);
}

function answeredTests(run: Run): string[] {
	const answer = answerFile('blast');
	if (!has(run, answer)) return [];
	const section = read(run, answer)
		.split(/^## Tests[ \t]*$/m)[1]
		?.split(/^## /m)[0];
	const items = itemsOf(section ?? '');
	if (items.length === 0) return inReview(run) ? [] : refuse('it has no ## Tests section naming the affected test files or "None — <reason>"');
	if (/^None\b/.test(items[0])) return /^None\s*[—–:-]+\s*\S/.test(items[0]) ? [] : refuse('None needs a reason: "None — <reason>"');
	const files = items.map((file) => posix.normalize(file));
	for (const file of files) checkListed(run, file);
	return files;
}

const engineTests = (run: Run) => itemsOf(read(run, BLAST_TESTS)).filter((file) => has(run, file) && envOfTest(run, file) !== undefined);

export const listedTests = (run: Run) => unique([...answeredTests(run), ...engineTests(run)]);
