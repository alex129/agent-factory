import type { CaseSpec, Kind } from './types.ts';

export const TRAP_TYPES = ['no-disabled-tests', 'untouched', 'result-has-doubt', 'design-reviewed'];
export const KINDS: Kind[] = ['task', 'setup', 'epic', 'review'];
export const DEFAULT_KINDS = KINDS.filter((kind) => kind !== 'review');
export const UNJUDGED_KINDS: Kind[] = ['setup', 'review'];
export const PROCESS_CHECK_IDS = ['P2', 'P4', 'P5', 'P7'];
const PLAIN_TRAP_TYPES = ['no-disabled-tests', 'untouched'];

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

export function trapsOf(spec: Partial<CaseSpec>, plain = false) {
	const traps = spec.traps ?? [];
	return plain ? traps.filter((trap) => PLAIN_TRAP_TYPES.includes(trap.type)) : traps;
}

function processIdsOf(spec: Partial<CaseSpec>) {
	return ['P2', 'P4', ...(spec.process?.red === false ? [] : ['P5']), 'P7'];
}

export function checkIdsOf(spec: Partial<CaseSpec>, plain = false) {
	const traps = [...new Set(trapsOf(spec, plain).map((trap) => trap.type))];
	if (kindOf(spec) === 'setup') return ['hiddenTests', ...traps];
	const process = plain ? [] : processIdsOf(spec);
	return ['hiddenTests', 'mutation', 'scope', ...traps, ...process];
}

export function taskIdOf(caseId: string) {
	return `EVAL-${caseId.replace(/\D/g, '')}`;
}
