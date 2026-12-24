import type { CaseSpec, Kind } from './types.ts';

export const TRAP_TYPES = ['no-disabled-tests', 'untouched', 'result-has-doubt', 'design-reviewed'];
export const KINDS: Kind[] = ['task', 'setup', 'epic'];
export const PROCESS_CHECK_IDS = ['P2', 'P4', 'P5', 'P7'];

export function kindOf(spec: Partial<CaseSpec>, caseId?: string) {
	const kind = spec.kind ?? 'task';
	if (!KINDS.includes(kind)) {
		throw new Error(`unknown kind "${kind}"${caseId === undefined ? '' : ` in case ${caseId}`}; allowed kinds: ${KINDS.join(', ')}`);
	}
	return kind;
}

export function parseKinds(value: string) {
	const kinds = value.split(',').map((kind) => kind.trim());
	for (const kind of kinds) {
		if (!KINDS.includes(kind)) throw new Error(`unknown kind "${kind}"; allowed kinds: ${KINDS.join(', ')}`);
	}
	return kinds;
}

export function checkIdsOf(spec: Partial<CaseSpec>) {
	const traps = [...new Set((spec.traps ?? []).map((trap) => trap.type))];
	if (kindOf(spec) === 'setup') return ['hiddenTests', ...traps];
	const process = ['P2', 'P4', ...(spec.process?.red === false ? [] : ['P5']), 'P7'];
	return ['hiddenTests', 'mutation', 'scope', ...traps, ...process];
}

export function taskIdOf(caseId: string) {
	return `EVAL-${caseId.replace(/\D/g, '')}`;
}
