import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonFile } from './files.ts';
import { git, QUIET } from './git.ts';
import { CASES_DIR, PACKAGE_ROOT } from './paths.ts';
import { KINDS, kindOf } from './spec.ts';
import type { CaseSpec, Kind } from './types.ts';

function caseFile(caseId: string) {
	return join(CASES_DIR, caseId, 'case.json');
}

export function readCaseSpec(caseId: string): CaseSpec {
	return readJsonFile(caseFile(caseId));
}

export function caseSpec(caseId: string) {
	return existsSync(caseFile(caseId)) ? readCaseSpec(caseId) : undefined;
}

export function kindsOfCases(caseIds: string[]): Record<string, Kind> {
	return Object.fromEntries(caseIds.map((id) => [id, kindOf(caseSpec(id) ?? {}, id)]));
}

export function fullRunCaseIds(kinds: Kind[] = KINDS) {
	return readdirSync(CASES_DIR)
		.filter((id) => kinds.includes(kindOf(readCaseSpec(id), id)))
		.sort();
}

function kindAtCommit(repo: string, commit: string, id: string): Kind {
	return JSON.parse(git(repo, ['show', `${commit}:evals/cases/${id}/case.json`], QUIET)).kind ?? 'task';
}

export function casesAtCommit(commit: string, kind: Kind = 'task', repo = PACKAGE_ROOT) {
	try {
		return git(repo, ['ls-tree', '--name-only', `${commit}:evals/cases`], QUIET)
			.split('\n')
			.filter((id) => id !== '')
			.filter((id) => kindAtCommit(repo, commit, id) === kind)
			.sort();
	} catch {
		return fullRunCaseIds([kind]);
	}
}
