import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCaseSpec } from './cases.ts';
import { readJsonFile } from './files.ts';
import { git } from './git.ts';
import { gradeRep } from './grade-rep.ts';
import { CASES_DIR } from './paths.ts';
import { hasFinishedSession } from './records.ts';
import { checkoutRep, evalBase } from './repo.ts';
import { gradeReview } from './review.ts';
import { kindOf, UNJUDGED_KINDS } from './spec.ts';
import type { Branch, Mutate, RepResult } from './types.ts';

interface Graded {
	result: RepResult;
	metricsSection?: string | undefined;
	gitLog?: string | undefined;
}

interface Target {
	repo: string;
	entry: Branch;
	install: (workdir: string) => void;
	mutate: Mutate;
	plain: boolean;
}

function failedResult(caseId: string, state: 'timeout' | 'error', error?: string): RepResult {
	return {
		caseId,
		pass: false,
		state,
		timedOut: state === 'timeout',
		graders: {},
		mutation: null,
		tokens: null,
		timeMs: null,
		reviewRounds: null,
		changedFiles: [],
		...(error === undefined ? {} : { error }),
	};
}

export function gradeBranch({ repo, entry, install, mutate, plain }: Target): Graded {
	const caseDir = join(CASES_DIR, entry.caseId);
	const workdir = checkoutRep(repo, entry.branch);
	const failed = (state: 'timeout' | 'error', error?: string) => ({
		result: { ...failedResult(entry.caseId, state, error), ...(plain ? { plain } : {}) },
	});
	if (workdir === null) return failed('timeout');
	try {
		if (evalBase(workdir).unchanged || (plain && !hasFinishedSession(workdir))) return failed('timeout');
		const spec = readCaseSpec(entry.caseId);
		if (kindOf(spec, entry.caseId) === 'review') return { result: gradeReview({ caseId: entry.caseId, workdir, spec, plain }) };
		install(workdir);
		const { metricsSection, initial, final, ...result } = gradeRep({ caseId: entry.caseId, caseDir, workdir, mutate, plain });
		return { result, metricsSection, gitLog: git(workdir, ['log', '--name-status', `${initial}..${final}`]) };
	} catch (error) {
		return failed('error', (error as Error).message);
	} finally {
		rmSync(workdir, { recursive: true, force: true });
	}
}

export function judgeOfRep(judgeDir: string, entry: Branch, result: RepResult) {
	const spec = readCaseSpec(entry.caseId);
	if (result.plain || UNJUDGED_KINDS.includes(kindOf(spec, entry.caseId)) || result.timedOut || result.changedFiles?.length === 0) return {};
	const file = join(judgeDir, `judge-${entry.caseId}-${entry.rep}`, 'judge.json');
	if (!existsSync(file)) return { judge: null, judgeError: 'missing' };
	try {
		const { judge = null, judgeError } = readJsonFile(file);
		return { judge, ...(judgeError === undefined ? {} : { judgeError }) };
	} catch (error) {
		return { judge: null, judgeError: `unreadable: ${(error as Error).message}` };
	}
}

export function storeRep(repDir: string, { rep, model, result, gitLog, metricsSection }: Graded & { rep: number; model: string }) {
	mkdirSync(repDir, { recursive: true });
	if (gitLog !== undefined) writeFileSync(join(repDir, 'git-log.txt'), gitLog);
	if (metricsSection !== undefined) writeFileSync(join(repDir, 'metrics.md'), metricsSection);
	writeFileSync(join(repDir, 'result.json'), `${JSON.stringify({ rep, model, ...result }, null, 2)}\n`);
}
