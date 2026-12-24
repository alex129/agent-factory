import { execFileSync } from 'node:child_process';
import { COMMAND_MAX_BUFFER } from '../diff-size.ts';
import { loadRepositoryBinding, resolveProjectKey } from '../project-binding.ts';
import type { PullRequest, WorkflowRun } from './types.ts';

const REPORTED_WORKFLOWS = [{ label: 'CI', nameKey: 'ci.names.tests' }];
const PULLS_PER_PAGE = 100;
const FIRST_PAGE = 1;
const PULLS_ENDPOINT = `repos/{owner}/{repo}/pulls?state=all&per_page=${PULLS_PER_PAGE}`;
const PULL_FIELDS = '.[] | {number, body, head: .head.ref}';
const WORKFLOW_RUNS_ENDPOINT = 'repos/{owner}/{repo}/actions/runs';
const WORKFLOW_RUN_FIELDS = '.workflow_runs[] | {id, name, createdAt: .created_at, updatedAt: .updated_at}';
const FIRST_JOB_START_FIELDS = '{startedAt: ([.jobs[].started_at | select(. != null)] | min)}';

type ListedRun = Omit<WorkflowRun, 'firstJobStartedAt'> & { id: number };

function ghJsonLines<Row>(endpoint: string, jqFilter: string): Row[] {
	const output = execFileSync('gh', ['api', endpoint, '--jq', jqFilter], {
		encoding: 'utf8',
		maxBuffer: COMMAND_MAX_BUFFER,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	return output
		.split('\n')
		.filter((line) => line.trim() !== '')
		.map((line) => JSON.parse(line) as Row);
}

export function reportedWorkflows() {
	const binding = loadRepositoryBinding();
	return REPORTED_WORKFLOWS.map(({ label, nameKey }) => ({ label, name: resolveProjectKey(binding, nameKey) }));
}

function firstJobStartOf(runId: number) {
	const [jobStart] = ghJsonLines<{ startedAt?: unknown }>(
		`${WORKFLOW_RUNS_ENDPOINT}/${runId}/jobs?per_page=${PULLS_PER_PAGE}`,
		FIRST_JOB_START_FIELDS,
	);
	return typeof jobStart?.startedAt === 'string' ? jobStart.startedAt : null;
}

export function fetchWorkflowRunsFromGitHub({ head }: PullRequest): WorkflowRun[] {
	if (typeof head !== 'string' || head === '') return [];
	const names = reportedWorkflows().map(({ name }) => name);
	const endpoint = `${WORKFLOW_RUNS_ENDPOINT}?branch=${encodeURIComponent(head)}&per_page=${PULLS_PER_PAGE}`;
	return ghJsonLines<ListedRun>(endpoint, WORKFLOW_RUN_FIELDS)
		.filter((run) => names.includes(run.name))
		.map(({ id, name, createdAt, updatedAt }) => ({ name, createdAt, firstJobStartedAt: firstJobStartOf(id), updatedAt }));
}

export function fetchPullRequestsFromGitHub() {
	const pullRequests: PullRequest[] = [];
	for (let page = FIRST_PAGE; ; page++) {
		const rows = ghJsonLines<PullRequest>(`${PULLS_ENDPOINT}&page=${page}`, PULL_FIELDS);
		pullRequests.push(...rows);
		if (rows.length < PULLS_PER_PAGE) return pullRequests;
	}
}
