import { loadProjectBinding } from '../project-binding.ts';
import { checkRun, METRICS } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { blastRadius } from './blast.ts';
import { block, halt } from './blocks.ts';
import { implement } from './cycle.ts';
import { deliver, deliverStopped } from './delivery.ts';
import { keepFixStarts } from './fix-numbers.ts';
import { has, metrics } from './io.ts';
import { lockProtectedTests } from './protected-tests.ts';
import { recordFailure } from './launches.ts';
import { PLAN, RESULT, SUMMARY } from './paths.ts';
import { readPlan } from './plan.ts';
import { blockStart, currentBranchName } from './repository.ts';
import { reviewRounds } from './review.ts';
import { Stop } from './signals.ts';
import { terminal } from './terminal.ts';
import type { Binding, CommandContext, Run, State } from './types.ts';
import { verificationEnvironments, verifyWithRetry } from './verification.ts';

type RunOptions = { modes: string; noPr?: boolean; change?: string };

export function createRun({ cwd, now, entryUrl }: CommandContext, { modes, noPr = false, change = 'none' }: RunOptions): Run {
	return {
		cwd,
		now,
		entryUrl,
		modes,
		noPr,
		change,
		binding: loadProjectBinding(cwd) as unknown as Binding,
		plan: null,
		files: [],
		reports: [],
		pushes: [],
		afterPanel: [],
		afterApproval: false,
		verifyRuns: 0,
		takenVerifications: new Set(),
		round: 1,
	};
}

function stopBeforeImplementing(run: Run): string {
	if (!has(run, SUMMARY)) halt(run, { id: 'plan', title: `plan the issue and write ${PLAN}`, fragments: ['plan'] });
	terminal(run, { stop: 'stopped before implementing', end: 'early', delivery: 1 });
	return block(run, { id: 'done', title: `print ${RESULT}`, last: true });
}

function loadRunPlan(run: Run) {
	if (!has(run, METRICS)) throw new Refusal(`${METRICS} is missing: run node .agent-factory/bin/run-state.mjs init first`);
	const wrongBranch = checkRun(metrics(run), currentBranchName(run) || null);
	if (wrongBranch) throw new Refusal(`${wrongBranch}: run node .agent-factory/bin/run-state.mjs init first`);
	const plan = readPlan(run);
	run.plan = plan;
	const issue = metrics(run).match(/^issue (\S+)/m)?.[1];
	if (issue && plan.issue && issue !== plan.issue)
		throw new Refusal(`${PLAN} plans ${plan.issue} but the run record names ${issue}: write the plan of this run`);
}

function reviewIfDue(run: Run, state: State) {
	if (!state.review) return;
	run.round = state.round;
	state.end = reviewRounds(run, state);
	run.round = state.round;
	state.review = false;
	state.stop = state.end === 'needs-decision' ? 'falta una decisión' : null;
}

function advance(run: Run, state: State): string {
	implement(run);
	blastRadius(run);
	verifyWithRetry(run, verificationEnvironments(run, []));
	state.base = blockStart(run);
	for (;;) {
		reviewIfDue(run, state);
		terminal(run, { stop: state.stop, end: state.end as string, delivery: state.delivery });
		if (run.noPr) return block(run, { id: 'done', title: `present ${RESULT}`, fragments: ['summary'], last: true });
		deliver(run, state);
	}
}

export function walk(run: Run): string {
	if (!has(run, PLAN)) return stopBeforeImplementing(run);
	loadRunPlan(run);
	keepFixStarts(run);
	lockProtectedTests(run);
	const state: State = { round: 1, base: '', delivery: 1, review: true, end: null, stop: null };
	try {
		return advance(run, state);
	} catch (error) {
		if (!(error instanceof Stop)) throw error;
		run.round = state.round;
		recordFailure(run, error);
		return deliverStopped(run, state, error);
	}
}
