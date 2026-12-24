import { gateCommands } from '../project-binding.ts';
import { HARNESS_ENVIRONMENT_ID, harnessCommandWithoutTest } from '../project-binding.ts';
import { hasVerifyAccept, RUNS, verificationMarks } from '../run-state/record.ts';
import { halt, template } from './blocks.ts';
import { acceptDeveloper, developers } from './developers.ts';
import { environmentOfFile, unique } from './environments.ts';
import { has, metrics, read } from './io.ts';
import { launchMissing } from './launches.ts';
import { answerFile, digestOf } from './paths.ts';
import { lastEntry, requiredPlan } from './plan.ts';
import { failedRows, soloFiles } from './reports.ts';
import { baseBranch, blockStart, changedSince } from './repository.ts';
import { accept, accepted, ops } from './run-record.ts';
import { Stop } from './signals.ts';
import { testFailureSlot } from './test-failure.ts';
import { list } from './text.ts';
import type { Launch, Run } from './types.ts';

export function presentFiles(run: Run): string[] {
	const files = unique(run.files);
	const present = files.filter((file) => has(run, file));
	return present.length === 0 && files.length > 0 ? ['None (the block only deletes files)'] : present;
}

type Verification = { name: string; report: string; envs: string[]; extra?: string[] };

export function verifyLaunch(run: Run, { name, report, envs, extra = [] }: Verification): Launch {
	return {
		role: 'verify-runner',
		name,
		report,
		text: () =>
			[
				template(run, 'verify-runner', { report, digest: envs.map((id) => digestOf(run.change, id)).join('\nDigest: ') }).trimEnd(),
				`Environments: ${envs.join(', ')}`,
				`Base branch: ${baseBranch(run)}`,
				...list('Created/Modified files of the block', presentFiles(run)),
				...extra,
			].join('\n'),
	};
}

function foreignOnly(run: Run, reports: string[]): [string, string][] | null {
	const changed = changedSince(run, blockStart(run));
	const failing = reports.filter((report) => failedRows(read(run, report)).length > 0);
	const accepts: [string, string][] = [];
	for (const report of failing) {
		const text = read(run, report);
		const solo = soloFiles(text);
		if (solo.length === 0 || solo.some((item) => !item.alone || changed.includes(item.file))) return null;
		for (const command of failedRows(text)) for (const item of solo) accepts.push([command, item.file]);
	}
	return accepts;
}

function verificationNumber(run: Run, label: string | undefined): number {
	if (label === undefined) return run.verifyRuns + 1;
	const marks = verificationMarks(metrics(run));
	const own = marks.find((mark) => mark.label === label && !run.takenVerifications.has(mark.number));
	if (own) return own.number;
	let number = run.verifyRuns + 1;
	while (marks.some((mark) => mark.number === number)) number += 1;
	return number;
}

function takeVerification(run: Run, label: string | undefined): number {
	const number = verificationNumber(run, label);
	run.verifyRuns = Math.max(run.verifyRuns, number);
	if (label === undefined) return number;
	run.takenVerifications.add(number);
	accept(run, `${label}_verification${number}`);
	return number;
}

function harnessReplacement(run: Run, envs: string[]): string[] {
	const { verification } = run.binding.tests;
	const reduced = harnessCommandWithoutTest(verification);
	const runElsewhere = run.binding.environments.some(
		(environment) => envs.includes(environment.id) && gateCommands(environment).includes(verification.harness_test ?? ''),
	);
	return reduced !== undefined && runElsewhere ? [`Command replacement: run \`${reduced}\` instead of \`${verification.harness}\`.`] : [];
}

function verificationLaunches(run: Run, envs: string[], number: number): Launch[] {
	return envs.map((id) =>
		verifyLaunch(run, {
			name: `verify_run${number}_${id}`,
			report: `${RUNS}/verify_none_run${number}_${id}.md`,
			envs: [id],
			extra: [
				'The suites of the test kinds are not run by this runner.',
				`Re-run: ${number > 1 ? 'yes' : 'no'}`,
				...(id === HARNESS_ENVIRONMENT_ID ? harnessReplacement(run, envs) : []),
			],
		}),
	);
}

function acceptForeign(run: Run, number: number, accepts: [string, string][]) {
	for (const [command, file] of accepts) {
		if (hasVerifyAccept(metrics(run), command, file)) continue;
		ops(run, 'verify-accept', command, file);
	}
	if (!has(run, answerFile(`flaky_run${number}`)))
		halt(run, {
			id: 'verify-flaky',
			title: `run ${number} failed only on files foreign to the block that pass alone: record them, then write ${answerFile(`flaky_run${number}`)}`,
			fragments: ['verify-fail'],
			notes: accepts.map(([command, file]) => `Foreign «pasa solo»: ${file} (${command})`),
		});
}

type Outcome = { number: number; failed: string[]; reports: string[] };

function verifyRun(run: Run, envs: string[], label: string | undefined): Outcome {
	const number = takeVerification(run, label);
	const launches = verificationLaunches(run, envs, number);
	launchMissing(run, { id: 'verify', title: `verification run ${number}` }, launches);
	const reports = launches.map((launch) => launch.report);
	const failed = envs.filter((_, index) => failedRows(read(run, reports[index])).length > 0);
	if (failed.length === 0) return { number, failed, reports: [] };
	const accepts = foreignOnly(run, reports);
	if (accepts === null) return { number, failed, reports: reports.filter((report) => failedRows(read(run, report)).length > 0) };
	acceptForeign(run, number, accepts);
	return { number, failed: [], reports: [] };
}

export function environmentsTouched(run: Run, files: string[]): string[] {
	const plan = requiredPlan(run);
	const planned = plan.environments?.length ? plan.environments : unique(plan.entries.flatMap((entry) => entry.envs.map((env) => env.env)));
	const touched = unique(files.map((file) => environmentOfFile(run, file))).filter((id): id is string => id !== undefined && planned.includes(id));
	return touched.length === 0 || touched.includes('shared') ? planned : touched;
}

function countFailure(run: Run, number: number) {
	if (accepted(run, `verify_run${number}`)) return;
	ops(run, 'verificationFailures+1');
	accept(run, `verify_run${number}`);
}

function retry(run: Run, { number, failed, reports }: Outcome): string[] {
	const slots = failed.map((env) => {
		const suffix = failed.length > 1 ? `_${env}` : '';
		const name = `fix-tests${number}${suffix}`;
		return testFailureSlot(run, { name, stem: name, env, runNumber: number, reports });
	});
	const entry = lastEntry(run);
	return developers(run, { id: 'fix-tests', title: `verification run ${number} failed: one retry` }, slots, (result) =>
		acceptDeveloper(run, result, { entry, batch: `fix-tests${number}`, phase: 'fix-tests' }),
	);
}

export function verifyWithRetry(run: Run, envs: string[], label?: string) {
	const first = verifyRun(run, envs, label);
	if (first.failed.length === 0) return;
	countFailure(run, first.number);
	const files = retry(run, first);
	const second = verifyRun(run, environmentsTouched(run, files), label);
	if (second.failed.length === 0) return;
	countFailure(run, second.number);
	throw new Stop(`verification run ${second.number} failed again after its retry`, 'early', { fragments: ['verify-fail'] });
}
