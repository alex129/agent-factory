import { posix } from 'node:path';
import { configured } from '../captures.ts';
import { type DeclaredTestKind, testKinds } from '../project-binding.ts';
import { RUNS } from '../run-state/record.ts';
import { halt } from './blocks.ts';
import { acceptDeveloper, developers } from './developers.ts';
import { unique } from './environments.ts';
import { has, read } from './io.ts';
import { launchMissing } from './launches.ts';
import { answerFile } from './paths.ts';
import { lastEntry } from './plan.ts';
import { failedFiles, failedRows } from './reports.ts';
import { testFailureSlot } from './test-failure.ts';
import { list } from './text.ts';
import type { Launch, Run } from './types.ts';
import { environmentsTouched, verifyLaunch } from './verification.ts';

const sessionless = (kind: DeclaredTestKind) => kind.in_session === false;

export function kindFiles(run: Run, files: string[], selected = sessionless): string[] {
	return testKinds(run.binding)
		.filter(selected)
		.flatMap((kind) => files.filter((file) => has(run, file) && kind.files.some((glob) => posix.matchesGlob(file, glob))));
}

const publishesCaptures = (run: Run) => configured(run.binding.ci.ui_evidence?.branch) !== undefined;

export function captureFiles(run: Run, files: string[]): string[] {
	if (!publishesCaptures(run)) return [];
	return unique(kindFiles(run, files, (kind) => kind.captures === true));
}

export function chosenFiles(run: Run, answer: string): string[] {
	return read(run, answer)
		.split('\n')
		.map((line) => line.replace(/^\s*-\s*/, '').trim())
		.filter((line) => line !== '' && line !== 'None' && has(run, line));
}

export const hasSessionlessKinds = (run: Run) => testKinds(run.binding).some((kind) => !kind.in_session);

export const SKIPPED_PREFIX = 'skipped — ';

export const skippedFinalRun = (run: Run) => `${SKIPPED_PREFIX}no test kind ${testKinds(run.binding).length === 0 ? 'declared' : 'affected'}`;

export function finalRunLine(run: Run): string {
	if (run.finalRun) return run.finalRun;
	return kindFiles(run, unique(run.files)).length === 0 ? skippedFinalRun(run) : 'not run — the run ended without delivery';
}

type FinalRun = { label: string; envs: string[] };

function finalLaunch(run: Run, { label, envs }: FinalRun, number: number, listed: string[]): Launch {
	const name = `verify_${label}_final${number}`;
	const report = `${RUNS}/verify_none_${label.replace('fix', 'r')}_final${number}.md`;
	return verifyLaunch(run, { name, report, envs, extra: ['Final-run mode.', ...list('Files', listed)] });
}

function filesOfRound(run: Run, label: string): string[] {
	if (!hasSessionlessKinds(run)) return [];
	const answer = answerFile(`run_${label}`);
	if (!has(run, answer))
		halt(run, {
			id: 'fix-round-run',
			title: `list in ${answer} the files the test-impact skill maps to the fix (one per line, or None)`,
			fragments: ['deliver'],
		});
	return unique([...kindFiles(run, unique(run.files)), ...chosenFiles(run, answer)]);
}

function fixFailedRun(run: Run, { label, envs }: FinalRun, batch: string, report: string) {
	const slot = testFailureSlot(run, { name: `${label}-tests`, stem: `${label}-tests`, env: envs[0], runNumber: 1, reports: [report] });
	developers(run, { id: 'fix-tests', title: `the run of ${label} failed` }, [{ ...slot, owned: envs }], (result) =>
		acceptDeveloper(run, result, { entry: lastEntry(run), batch: `${batch.replace(' ', '')}-tests`, phase: 'fix-tests' }),
	);
}

export function finalRunOfRound(run: Run, { label, batch }: { label: string; batch: string }) {
	const files = filesOfRound(run, label);
	if (files.length === 0) return;
	const round = { label, envs: environmentsTouched(run, files) };
	launchMissing(run, { id: 'fix-round-run', title: `test kind run of ${label}` }, [finalLaunch(run, round, 1, files)]);
	const first = finalLaunch(run, round, 1, files).report;
	if (failedRows(read(run, first)).length === 0) return;
	fixFailedRun(run, round, batch, first);
	const rerun = finalLaunch(run, round, 2, failedFiles(read(run, first), files));
	launchMissing(run, { id: 'fix-round-run', title: `re-run of the failed files of ${label}` }, [rerun]);
}
