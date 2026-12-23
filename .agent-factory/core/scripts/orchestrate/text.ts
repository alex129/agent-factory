import { unique } from './environments.ts';
import type { EnvPlan } from './types.ts';

export const REJECTED = 'The previous report was rejected: ';

export const list = (title: string, items: string[]) => (items.length === 0 ? [] : [`${title}:`, ...items.map((item) => `- ${item}`)]);

export function pointers(envs: EnvPlan[]): string[] {
	const skills = unique(envs.flatMap((env) => env.skills ?? []));
	const sections = unique(envs.flatMap((env) => env.docSections ?? []));
	return [
		'## Skills',
		...(skills.length === 0 ? ['None'] : skills.map((skill) => `- \`${skill}\``)),
		'Read the sections each line names (a line naming none: the whole SKILL.md); do not load the others.',
		`Doc sections: ${sections.join('; ') || 'those bearing on the files of the diff'}`,
	];
}

export const owedList = (owed: string[]) => list('Owed items of your last report (the only work left)', owed);
