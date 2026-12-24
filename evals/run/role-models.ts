import { bucketsBy, bucketTotal } from '../../scripts/run-metrics-tokens.ts';
import type { MetricsBlock, TokenRow } from './types.ts';

const MAIN_SESSION_ROLES = ['orchestrator', 'leader'];

export function sumRoleModels(blocks: (MetricsBlock | null)[]): TokenRow[] {
	const rows = blocks.flatMap((block) => (block === null ? [] : block.tokens.byRoleModel));
	return Object.entries(bucketsBy(rows, (row: TokenRow) => `${row.role}\u0000${row.model}`)).map(([key, bucket]) => {
		const [role = '', model = ''] = key.split('\u0000');
		return { ...(bucket as unknown as Record<string, number>), role, model };
	});
}

export function otherModelsOf(measured: MetricsBlock[]) {
	const dominant = new Map<string, { model: string; tokens: number }>();
	for (const row of sumRoleModels(measured)) {
		const current = dominant.get(row.role);
		if (current === undefined || bucketTotal(row) > current.tokens) dominant.set(row.role, { model: row.model, tokens: bucketTotal(row) });
	}
	const mainModel = MAIN_SESSION_ROLES.map((role) => dominant.get(role)?.model).find((model) => model !== undefined);
	const others: Record<string, string[]> = {};
	for (const [role, { model }] of [...dominant].sort(([a], [b]) => a.localeCompare(b))) {
		if (model !== mainModel) others[model] = [...(others[model] ?? []), role];
	}
	return Object.fromEntries(Object.entries(others).sort(([a], [b]) => a.localeCompare(b)));
}
