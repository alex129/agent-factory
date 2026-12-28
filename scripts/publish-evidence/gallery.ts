import { posix } from 'node:path';
import { captionOf, encodedPath, evidencePath, foldersOf, type Group, type Location } from './comment.ts';

const DESKTOP = { columns: 2, width: 420 };
const MOBILE = { columns: 3, width: 260 };
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const SHORT_SHA = 7;

export type Page = { path: string; content: string };

type PageLocation = Pick<Location, 'pr' | 'sha'>;

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (character) => ENTITIES[character]);

const isMobile = (capture: string) => posix.basename(capture, '.png').endsWith('-mobile');

function tableOf({ environment, captures }: Group, { columns, width }: typeof DESKTOP): string {
	const cells = captures.map((capture) => {
		const link = encodedPath(posix.basename(capture));
		const caption = escapeHtml(captionOf(capture, environment));
		return `<td><a href="${link}"><img src="${link}" width="${width}" alt="${caption}"></a><br>${caption}</td>`;
	});
	const rows = Array.from(
		{ length: Math.ceil(cells.length / columns) },
		(_, row) => `<tr>${cells.slice(row * columns, (row + 1) * columns).join('')}</tr>`,
	);
	return ['<table>', ...rows, '</table>'].join('\n');
}

function layoutOf(group: Group, heading: string): string[] {
	const mobile = group.captures.filter(isMobile);
	const desktop = group.captures.filter((capture) => !isMobile(capture));
	if (mobile.length === 0) return [tableOf(group, DESKTOP)];
	if (desktop.length === 0) return [tableOf(group, MOBILE)];
	return [
		`${heading} Desktop`,
		tableOf({ ...group, captures: desktop }, DESKTOP),
		`${heading} Mobile`,
		tableOf({ ...group, captures: mobile }, MOBILE),
	];
}

function pageOf({ pr, sha }: PageLocation, folder: string, groups: Group[]): Page {
	const sections =
		groups.length === 1 ? layoutOf(groups[0], '##') : groups.flatMap((group) => [`## ${group.environment}`, ...layoutOf(group, '###')]);
	const content = [`# UI evidence — ${escapeHtml(posix.basename(folder))}`, `PR #${pr}, commit ${sha.slice(0, SHORT_SHA)}`, ...sections].join('\n\n');
	return { path: evidencePath({ pr, sha }, `${folder}/README.md`), content: `${content}\n` };
}

export function galleryPages(location: PageLocation, groups: Group[]): Page[] {
	const folders = foldersOf(groups.flatMap((group) => group.captures));
	return folders.map(({ folder }) => {
		const inFolder = groups
			.map(({ environment, captures }) => ({ environment, captures: captures.filter((capture) => posix.dirname(capture) === folder) }))
			.filter((group) => group.captures.length > 0);
		return pageOf(location, folder, inFolder);
	});
}
