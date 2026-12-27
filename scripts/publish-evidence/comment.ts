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

function captionOf(capture: string, environment: string): string {
	const name = posix.basename(capture, '.png');
	const prefix = `${environment}-`;
	const own = name.startsWith(prefix) ? name.slice(prefix.length) : name;
	return own.replace(/^(\d+)-/, '$1. ').replaceAll('-', ' ');
}

function urlOf({ forgeUrl, repo, branch, pr, sha }: Location, capture: string): string {
	const path = capture.split('/').map(encodeURIComponent).join('/');
	return `${forgeUrl}/${repo}/blob/${branch}/pr-${pr}/${sha}/${path}?raw=true`;
}

export function commentBody(marker: string, location: Location, groups: Group[]): string {
	const images = (environment: string) => (capture: string) => {
		const caption = captionOf(capture, environment);
		return `${caption}\n\n![${caption}](${urlOf(location, capture)})`;
	};
	return [
		marker,
		'### UI evidence',
		`Commit ${location.sha}`,
		...groups.flatMap((group) => [`#### ${group.environment}`, ...group.captures.map(images(group.environment))]),
	].join('\n\n');
}

export const countsOf = (groups: Group[]) => groups.map((group) => `${group.captures.length} ${group.environment}`).join(' / ');
