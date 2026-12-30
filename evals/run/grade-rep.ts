import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadProjectBinding, resolveBindingReferences } from '../../scripts/project-binding.ts';
import { changedFilesIn, WITHOUT_OUTSIDE_CHANGES } from './diff.ts';
import { readIfExists, readJsonFile } from './files.ts';
import { git } from './git.ts';
import { gradeProcess } from './grade-process.ts';
import { gradeScope, gradeTraps } from './graders.ts';
import { gradeHiddenTests, hiddenTestCounts } from './hidden-tests.ts';
import { gradeMutation, runMutation } from './mutation.ts';
import { readArchivedMetricsText, readRunMetricsText, readRunRecords, readUsage, runFileNames } from './records.ts';
import { FIXTURE_DIR } from './paths.ts';
import { evalBase } from './repo.ts';
import { gradeReview } from './review.ts';
import { kindOf, trapsOf } from './spec.ts';
import type { Binding, CaseSpec, HiddenTestCounts, Mutate, MutationResult, ProcessResult, RepResult } from './types.ts';

const MUTATION_PASS_SCORE = 90;

function bindingOf(workdir: string): Binding | null {
	try {
		return resolveBindingReferences(loadProjectBinding(workdir)) as Binding;
	} catch {
		return null;
	}
}

interface Change {
	workdir: string;
	initial: string;
	final: string;
}

function changeOf({ workdir, initial, final }: Change) {
	const changedFiles = changedFilesIn(git(workdir, ['diff', '--no-renames', '--name-status', initial, final]));
	const diff = git(workdir, ['diff', '--no-renames', initial, final, ...WITHOUT_OUTSIDE_CHANGES]);
	return { changedFiles, diff };
}

function runHiddenTests(workdir: string, caseDir: string, { spec, isSetup }: { spec: CaseSpec; isSetup: boolean }) {
	cpSync(join(caseDir, 'hidden-tests'), join(workdir, 'hidden-tests'), { recursive: true });
	const pass = gradeHiddenTests({ workdir, command: spec.grade }).pass;
	const counts = isSetup ? undefined : hiddenTestCounts(workdir);
	rmSync(join(workdir, 'hidden-tests'), { recursive: true, force: true });
	return { pass, counts };
}

function mutationPasses(mutation: MutationResult, spec: CaseSpec) {
	const { error, score } = mutation;
	return error === undefined && (score === null || (score ?? 0) >= (spec.mutationPassScore ?? MUTATION_PASS_SCORE));
}

function hasEnded(workdir: string, isSetup: boolean, recordedEnd: boolean) {
	if (!isSetup) return recordedEnd;
	const setupResult = readIfExists(join(workdir, '.agent-runs/setup-result.md'));
	return setupResult !== undefined && !/missing answer|stopped:/.test(setupResult);
}

interface TaskOutcome {
	processResult: ProcessResult | null;
	counts: HiddenTestCounts | null | undefined;
	mutation: MutationResult | undefined;
}

function taskFields({ isSetup, plain }: { isSetup: boolean; plain: boolean }, { processResult, counts, mutation }: TaskOutcome) {
	if (isSetup) return {};
	return { hiddenTestCounts: counts, mutation, ...(plain ? { plain } : { process: processResult }) };
}

interface Repetition {
	caseId: string;
	caseDir: string;
	workdir: string;
	mutate?: Mutate;
	plain?: boolean;
}

type Graded = RepResult & { metricsSection?: string | undefined; initial?: string; final?: string };

export function gradeRep({ caseId, caseDir, workdir, mutate = runMutation, plain = false }: Repetition): Graded {
	const spec: CaseSpec = readJsonFile(join(caseDir, 'case.json'));
	if (kindOf(spec, caseId) === 'review') return gradeReview({ caseId, workdir, spec, plain });
	const { base: initial, head: final } = evalBase(workdir);
	const records = readRunRecords(workdir);
	const { changedFiles, diff } = changeOf({ workdir, initial, final });
	const binding = bindingOf(plain ? FIXTURE_DIR : workdir);
	const isSetup = kindOf(spec, caseId) === 'setup';
	const hidden = runHiddenTests(workdir, caseDir, { spec, isSetup });
	const processResult = isSetup || plain ? null : gradeProcess({ workdir, final, spec, binding });
	const graders: Record<string, boolean> = {
		hiddenTests: hidden.pass,
		...(isSetup ? {} : { scope: gradeScope(changedFiles, spec.allowedPaths).pass }),
		...(processResult === null ? {} : { process: processResult.pass }),
	};
	const metricsText = [readRunMetricsText(workdir), readArchivedMetricsText(workdir)].join('\n');
	const trapContext = { diff, changedFiles, metricsText, runFiles: runFileNames(workdir) };
	for (const trap of trapsOf(spec, plain)) graders[trap.type] = gradeTraps(trap, trapContext).pass;
	const mutation = isSetup ? undefined : gradeMutation({ workdir, initial, final, spec, binding, mutate });
	if (mutation !== undefined) graders.mutation = mutationPasses(mutation, spec);
	const state = plain || hasEnded(workdir, isSetup, records.ended) ? 'complete' : 'incomplete';
	const unchangedPlain = plain && changedFiles.length === 0;

	return {
		caseId,
		pass: state === 'complete' && !unchangedPlain && Object.values(graders).every(Boolean),
		state,
		timedOut: false,
		graders,
		...taskFields({ isSetup, plain }, { processResult, counts: hidden.counts, mutation }),
		...records,
		...(isSetup || plain ? readUsage(workdir) : {}),
		changedFiles,
		initial,
		final,
	};
}
