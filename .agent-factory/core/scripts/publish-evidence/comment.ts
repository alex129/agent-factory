import { posix } from 'node:path';
import { claimingEnvironment, environmentOfFile, environmentsOf } from '../orchestrate/environments.ts';
import type { Binding } from '../orchestrate/types.ts';

const UNPLACED = 'other';

export type Location = { forgeUrl: string; repo: string; branch: string; pr: string; sha: string };

export type Group = { environment: string; captures: string[] };

function namedEnvironment(ids: string[], capture: string): string | undefined {
	const name = posix.basename(capture);
	return ids.filter((id) => name.startsWith(`${id}-`)).sort((left, right) => right.length - left.length)[0];
}

export function groupByEnvironment(binding: Binding, captures: string[]): Group[] {
	const ids = environmentsOf(binding).map((entry) => entry.id);
	const environmentOfCapture = (capture: string) =>
		claimingEnvironment(binding, capture) ?? namedEnvironment(ids, capture) ?? environmentOfFile({ binding }, capture) ?? UNPLACED;
	const placed = captures.map((capture) => ({ capture, environment: environmentOfCapture(capture) }));
	return [...ids, UNPLACED]
		.map((environment) => ({
			environment,
			captures: placed.filter((item) => item.environment === environment).map((item) => item.capture),
		}))
		.filter((group) => group.captures.length > 0);
}

export function captionOf(capture: string, environment: string): string {
	const name = posix.basename(capture, '.png');
	const prefix = `${environment}-`;
	const own = name.startsWith(prefix) ? name.slice(prefix.length) : name;
	return own.replace(/^(\d+)-/, '$1. ').replaceAll('-', ' ');
}

export const evidencePath = ({ pr, sha }: Pick<Location, 'pr' | 'sha'>, path: string) => `pr-${pr}/${sha}/${path}`;

export const encodedPath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function foldersOf(captures: string[]) {
	const folders = [...new Set(captures.map((capture) => posix.dirname(capture)))];
	return folders.map((folder) => ({ folder, captures: captures.filter((capture) => posix.dirname(capture) === folder) }));
}

export function commentBody(marker: string, location: Location, groups: Group[]): string {
	const { forgeUrl, repo, branch } = location;
	const gallery = ({ folder, captures }: ReturnType<typeof foldersOf>[number]) => {
		const url = `${forgeUrl}/${repo}/tree/${branch}/${evidencePath(location, encodedPath(folder))}`;
		const names = captures.map((capture) => `\`${posix.basename(capture)}\``).join(', ');
		return `[Open the gallery (${captures.length} captures)](${url})\n\n${names}`;
	};
	return [
		marker,
		'### UI evidence',
		`Commit ${location.sha}`,
		...groups.flatMap((group) => [`#### ${group.environment}`, ...foldersOf(group.captures).map(gallery)]),
	].join('\n\n');
}

export const countsOf = (groups: Group[]) => groups.map((group) => `${group.captures.length} ${group.environment}`).join(' / ');
