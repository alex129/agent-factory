import { renderRunMetricsComment } from './run-metrics-block.ts';
import { bucketTotal } from './run-metrics/buckets.ts';
import { PHASES } from './run-metrics/events.ts';
import { EMPTY_CELL, MINUTE_MS, roundToOneDecimal } from './run-metrics/format.ts';
import { costCell, renderTokensTable } from './run-metrics/tokens-table.ts';
import type { LspTotals, Round, RunCosts, RunMetricsBlock, Span, TokenSummary } from './run-metrics/types.ts';

const SECTION_HEADING = '## Métricas';
const BLOCK_SEPARATOR = '\n\n';
const TRAILING_NEWLINE = /\n$/;
const PHASES_HEADER = ['| fase | inicio | fin | duración (min) | inactivo (min) |', '|---|---|---|---|---|'];
const ROUNDS_HEADER = [
	'| ronda | tipo | inicio | fin | duración (min) | critical | warning | confirmed | refuted | por lente |',
	'|---|---|---|---|---|---|---|---|---|---|',
];
const ROLE_MODEL_CAPTION = '**Tokens por rol y modelo**';
const ROLE_MODEL_HEADER = ['| rol | modelo | agentes | peticiones | tokens | contexto pico | coste |', '|---|---|---|---|---|---|---|'];
const ISO_TIME_START = 11;
const ISO_TIME_END = 19;
const UTC_SUFFIX = 'Z';
const LIST_SEPARATOR = ', ';
const LINE_BREAKS = /\s*[\r\n]+\s*/g;

function timeCell(at: string | null | undefined) {
	const time = Date.parse(at ?? '');
	if (!Number.isFinite(time)) return EMPTY_CELL;
	return `${new Date(time).toISOString().slice(ISO_TIME_START, ISO_TIME_END)}${UTC_SUFFIX}`;
}

function durationCell(span: Partial<Span>) {
	const duration = Date.parse(span.end ?? '') - Date.parse(span.start ?? '');
	if (!Number.isFinite(duration) || duration < 0) return EMPTY_CELL;
	return String(roundToOneDecimal(duration / MINUTE_MS));
}

function numberCell(value: number | null | undefined) {
	return Number.isFinite(value) ? String(value) : EMPTY_CELL;
}

function textCell(value: unknown) {
	return value === null || value === undefined ? EMPTY_CELL : String(value);
}

function tableRow(cells: string[]) {
	return `| ${cells.join(' | ')} |`;
}

function phasesTable(phases: Record<string, Span> | undefined) {
	const rows = PHASES.map((phase) => {
		const span: Partial<Span> = phases?.[phase] ?? {};
		return tableRow([phase, timeCell(span.start), timeCell(span.end), durationCell(span), numberCell(span.idleMinutes)]);
	});
	return [...PHASES_HEADER, ...rows].join('\n');
}

function lensesCell(byLens: Round['byLens'] | undefined) {
	const lenses = Object.entries(byLens ?? {}).map(([lens, { critical, warning }]) => `${lens} ${critical}/${warning}`);
	return lenses.length === 0 ? EMPTY_CELL : lenses.join(LIST_SEPARATOR);
}

function roundsTable(rounds: Round[]) {
	const rows = rounds.map((round) =>
		tableRow([
			String(round.n),
			textCell(round.kind),
			timeCell(round.start),
			timeCell(round.end),
			durationCell(round),
			numberCell(round.critical),
			numberCell(round.warning),
			numberCell(round.confirmedCritical),
			numberCell(round.refuted),
			lensesCell(round.byLens),
		]),
	);
	return [...ROUNDS_HEADER, ...rows].join('\n');
}

function absentValue(reason: unknown) {
	return `${EMPTY_CELL} (${String(reason).replace(LINE_BREAKS, ' ').trim()})`;
}

function harnessVersionLine(block: RunMetricsBlock) {
	const version = block.harnessVersion === null ? absentValue(block.nullReasons.harnessVersion) : block.harnessVersion;
	return `- Versión del harness: ${version}`;
}

function countersLine(block: RunMetricsBlock) {
	return `- Contadores: ${Object.entries(block.counts)
		.map(([key, value]) => `${key}=${value}`)
		.join(LIST_SEPARATOR)}`;
}

function diffLine(block: RunMetricsBlock) {
	if (block.diff === null) return `- Diff: ${absentValue(block.nullReasons.diff)}`;
	const { files, added, removed } = block.diff;
	return `- Diff: ${files} ficheros, +${added} / -${removed}`;
}

function verdictLine(block: RunMetricsBlock) {
	return block.verdict === null ? `- Veredicto: ${absentValue(block.nullReasons.verdict)}` : `- Veredicto: ${block.verdict}`;
}

function lspLine({ calls, failed, symbols, references, newFiles, empty, ms }: LspTotals) {
	return `- LSP: llamadas=${calls}, fallidas=${failed}, símbolos=${symbols}, referencias=${references}, ficheros nuevos=${newFiles}, respuestas vacías=${empty}, tiempo=${ms} ms`;
}

function bulletLines(block: RunMetricsBlock) {
	const lsp = block.lsp === undefined ? [] : [lspLine(block.lsp)];
	return [harnessVersionLine(block), countersLine(block), diffLine(block), verdictLine(block), ...lsp].join('\n');
}

function roleModelParts(tokens: TokenSummary, costs: RunCosts | null) {
	if (!Array.isArray(tokens.byRoleModel) || tokens.byRoleModel.length === 0) return [];
	const rows = tokens.byRoleModel.map((row, index) =>
		tableRow([
			row.role,
			row.model,
			numberCell(row.agents),
			String(row.requests),
			String(bucketTotal(row)),
			String(row.peakContext),
			costCell(costs?.byRoleModel?.[index]),
		]),
	);
	return [`${ROLE_MODEL_CAPTION}${BLOCK_SEPARATOR}${[...ROLE_MODEL_HEADER, ...rows].join('\n')}`];
}

export function renderUnavailableSection(reason: string) {
	return `${SECTION_HEADING}${BLOCK_SEPARATOR}Métricas no disponibles: ${reason}\n`;
}

export function renderMetricsSection(block: RunMetricsBlock, costs: RunCosts | null = null) {
	const parts = [
		SECTION_HEADING,
		phasesTable(block.phases),
		...(block.rounds.length === 0 ? [] : [roundsTable(block.rounds)]),
		bulletLines(block),
		renderTokensTable(block.tokens, costs).replace(TRAILING_NEWLINE, ''),
		...roleModelParts(block.tokens, costs),
		renderRunMetricsComment(block),
	];
	return `${parts.join(BLOCK_SEPARATOR)}\n`;
}
