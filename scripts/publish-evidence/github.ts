import { spawnSync } from 'node:child_process';
import { OUTPUT_MAX_BUFFER } from '../run-state/git.ts';

export type Comment = { id: number; body: string; html_url: string };

type Pull = { number: number; head: { repo: { full_name: string } | null }; base: { repo: { full_name: string } } };

function gh(cwd: string, args: string[], input?: string): string {
	const result = spawnSync('gh', ['api', ...args], { cwd, input, encoding: 'utf8', maxBuffer: OUTPUT_MAX_BUFFER });
	if (result.status !== 0) throw new Error(`gh failed: ${result.error?.message ?? result.stderr.trim()}`);
	return result.stdout;
}

export function github(cwd: string, repo: string) {
	const path = (rest: string) => `repos/${repo}/${rest}`;
	const list = <Item>(rest: string): Item[] =>
		gh(cwd, ['--paginate', path(rest), '--jq', '.[] | @json'])
			.split('\n')
			.filter((line) => line !== '')
			.map((line) => JSON.parse(line));
	const send = (method: string, rest: string, body: string): Comment =>
		JSON.parse(gh(cwd, ['-X', method, path(rest), '--input', '-'], JSON.stringify({ body })));
	return {
		isFork(pr: string): boolean {
			const pull: Pull = JSON.parse(gh(cwd, [path(`pulls/${pr}`)]));
			return pull.head.repo?.full_name !== pull.base.repo.full_name;
		},
		openPulls: () => list<Pull>('pulls?state=open&per_page=100').map((pull) => String(pull.number)),
		comments: (pr: string) => list<Comment>(`issues/${pr}/comments?per_page=100`),
		comment(_id: number): Comment {
			throw new Error('not implemented: GitHub.comment');
		},
		createComment: (pr: string, body: string) => send('POST', `issues/${pr}/comments`, body),
		editComment: (id: number, body: string) => send('PATCH', `issues/comments/${id}`, body),
		deleteComment: (id: number) => gh(cwd, ['-X', 'DELETE', path(`issues/comments/${id}`)]),
	};
}

export type GitHub = ReturnType<typeof github>;
