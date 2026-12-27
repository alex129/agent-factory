import type { Group, Location } from './comment.ts';

export type Page = { path: string; content: string };

export function galleryPages(_location: Pick<Location, 'pr' | 'sha'>, _groups: Group[]): Page[] {
	throw new Error('not implemented: galleryPages');
}
