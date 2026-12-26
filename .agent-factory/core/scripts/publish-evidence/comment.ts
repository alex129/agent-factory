import { posix } from 'node:path';
import { environmentOfFile } from '../orchestrate/environments.ts';
import type { Binding } from '../orchestrate/types.ts';

const UNPLACED = 'other';

export type Location = { forgeUrl: string; repo: string; branch: string; pr: string; sha: string };

export type Group = { environment: string; captures: string[] };

export function groupByEnvironment(binding: Binding, captures: string[]): Group[] {
	const placed = captures.map((capture) => ({ capture, environment: environmentOfFile({ binding }, capture) ?? UNPLACED }));
	return [...binding.environments.map((entry) => entry.id), 'harness', UNPLACED]
		.map((environment) => ({
			environment,
			captures: placed.filter((item) => item.environment === environment).map((item) => item.capture),
		}))
		.filter((group) => group.captures.length > 0);
}

const captionOf = (capture: string) =>
	posix
		.basename(capture, '.png')
		.replace(/^(\d+)-/, '$1. ')
		.replaceAll('-', ' ');

function urlOf({ forgeUrl, repo, branch, pr, sha }: Location, capture: string): string {
	const path = capture.split('/').map(encodeURIComponent).join('/');
	return `${forgeUrl}/${repo}/blob/${branch}/pr-${pr}/${sha}/${path}?raw=true`;
}

export function commentBody(marker: string, location: Location, groups: Group[]): string {
	const images = (capture: string) => `${captionOf(capture)}\n\n![${captionOf(capture)}](${urlOf(location, capture)})`;
	return [
		marker,
		'### UI evidence',
		`Commit ${location.sha}`,
		...groups.flatMap((group) => [`#### ${group.environment}`, ...group.captures.map(images)]),
	].join('\n\n');
}

export const countsOf = (groups: Group[]) => groups.map((group) => `${group.captures.length} ${group.environment}`).join(' / ');
