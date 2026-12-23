import { RUNS } from '../run-state/record.ts';
import { template } from './blocks.ts';
import { environment } from './environments.ts';
import { gitOut, has, read } from './io.ts';
import { digestOf } from './paths.ts';
import { issuesIn, markedLines } from './reports.ts';
import { range } from './repository.ts';
import { claimsBlock, developerReports, devReports, resultsBlock, reviewContext, skillsOf, specBlock, stillRed } from './review-inputs.ts';
import { list, REJECTED } from './text.ts';
import type { Run } from './types.ts';

export type Review = {
	name: string;
	report: string;
	envs: string[];
	diffPaths: string;
	base: string;
	round: number;
	rejected?: string;
};

function gapsOf(run: Run, round: number): string[] {
	const developed = devReports(run);
	return [
		...new Set([
			...developed.flatMap((path) => issuesIn(read(run, path))),
			...developed.flatMap((path) => markedLines(read(run, path), 'Handed on:')),
			...stillRed(run, round),
		]),
	];
}

function refutedByRepro(run: Run): string[] {
	return devReports(run).flatMap((path) =>
		[...read(run, path).matchAll(/^\| *(F\d+) *\| *([^|]+?) *\| *passes\b/gm)].map((match) => `Refuted by repro: ${match[1]} — ${match[2]}`),
	);
}

function newFiles(run: Run): string {
	const files = gitOut(run, 'ls-files', '--others', '--exclude-standard')
		.split('\n')
		.filter((file) => file && !file.startsWith(RUNS));
	return files.join(', ') || 'none';
}

function reReview(run: Run, { round, base, diffPaths }: Review): string[] {
	const previous = `${RUNS}/review_${run.change}_r${round - 1}.md`;
	if (round <= 1 || !has(run, previous)) return [];
	return [
		'--- PREVIOUS REVIEW ---',
		`Round: ${round - 1}`,
		`Path: ${previous}`,
		'--- END PREVIOUS REVIEW ---',
		'--- FIX DIFF ---',
		`Command: git diff ${base} -- ${diffPaths}`,
		`Newly created files: ${newFiles(run)}`,
		'--- END FIX DIFF ---',
		...refutedByRepro(run),
	];
}

export function reviewerText(run: Run, review: Review): string {
	const { name, report, envs, diffPaths, base, round, rejected } = review;
	const digests = envs.map((id) => digestOf(run.change, id));
	const domains = envs.map((id) => `${id}: ${environment(run, id)?.domain_design_paths?.join(', ') || 'none'}`);
	return [
		template(run, name, { report, digest: digests.join('\nDigest: ') }).trimEnd(),
		`Change: ${run.change}`,
		`Round: ${round}`,
		`Environment: ${envs.join(', ')}`,
		`Diff: git diff ${range(run, base)} --stat; git diff ${range(run, base)} -- ${diffPaths}; git status --short`,
		...reviewContext(run),
		...resultsBlock(run),
		...developerReports(run),
		`Domain design paths: ${domains.join('; ')}`,
		...specBlock(run, run.change),
		...claimsBlock(run),
		...reReview(run, review),
		...list('Known gaps', gapsOf(run, round)),
		...(rejected ? [`${REJECTED}${rejected}`] : []),
		...skillsOf(run, envs),
	].join('\n');
}
