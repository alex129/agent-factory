import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';
import { QUALITY_KEYS, renderRunMetricsComment } from './run-metrics-block.mjs';
import { budgetThreshold, isOverBudget } from './run-metrics-budget.mjs';
import { MINUTE_MS, roundToOneDecimal, spanDuration } from './run-metrics-time.mjs';
import { EMPTY_CELL, formatDollars, formatTotalDollars, PHASES, renderTokensTable } from './run-metrics-tokens.mjs';

const SECTION_HEADING_KEY = 'reports.sections.metrics';
const BLOCK_SEPARATOR = '\n\n';
const PHASES_HEADER = ['| fase | inicio | fin | duración (min) | inactivo (min) |', '|---|---|---|---|---|'];
const ROUNDS_HEADER = [
	'| ronda | tipo | inicio | fin | duración (min) | critical | warning | confirmed | refuted | por lente |',
	'|---|---|---|---|---|---|---|---|---|---|',
];
const ISO_TIME_START = 11;
const ISO_TIME_END = 19;
const UTC_SUFFIX = 'Z';
const RESUMED_ROUND_SUFFIX = ' (reanudada)';
const LENS_SEPARATOR = ', ';
const COUNTER_SEPARATOR = ', ';
const RESUMED_YES = 'sí';
const RESUMED_NO = 'no';
const NO_CTX_OPTIONS = 'ninguna';
const CTX_OPTION_SEPARATOR = ' · ';
const TRAILING_NEWLINE = /\n$/;
const LINE_BREAKS = /\s*[\r\n]+\s*/g;
const BUG_ID_SEPARATOR = ', ';
export const POST_MERGE_BUGS_PREFIX = '- Bugs tras el merge:';
export const QUALITY_SIGNALS_PREFIX = '- Señales de calidad:';

function timeCell(at) {
	const time = Date.parse(at ?? '');
	if (!Number.isFinite(time)) return EMPTY_CELL;
	return `${new Date(time).toISOString().slice(ISO_TIME_START, ISO_TIME_END)}${UTC_SUFFIX}`;
}

function durationCell(span) {
	const duration = spanDuration(span);
	return duration === null ? EMPTY_CELL : String(roundToOneDecimal(duration / MINUTE_MS));
}

function numberCell(value) {
	return Number.isFinite(value) ? String(value) : EMPTY_CELL;
}

function tableRow(cells) {
	return `| ${cells.join(' | ')} |`;
}

function phasesTable(phases) {
	const rows = PHASES.map((phase) => {
		const span = phases?.[phase] ?? {};
		return tableRow([phase, timeCell(span.start), timeCell(span.end), durationCell(span), numberCell(span.idleMinutes)]);
	});
	return [...PHASES_HEADER, ...rows].join('\n');
}

function lensesCell(byLens) {
	const lenses = Object.entries(byLens ?? {}).map(([lens, { critical, warning }]) => `${lens} ${critical}/${warning}`);
	return lenses.length === 0 ? EMPTY_CELL : lenses.join(LENS_SEPARATOR);
}

function roundKindCell(round) {
	const kind = round.kind ?? EMPTY_CELL;
	return round.resumed === true ? `${kind}${RESUMED_ROUND_SUFFIX}` : kind;
}

function roundsTable(rounds) {
	const rows = rounds.map((round) =>
		tableRow([
			String(round.n),
			roundKindCell(round),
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

function keyValues(entries) {
	return entries.map(([key, value]) => `${key}=${value}`).join(COUNTER_SEPARATOR);
}

function absentValue(reason) {
	return `${EMPTY_CELL} (${String(reason).replace(LINE_BREAKS, ' ').trim()})`;
}

function diffLine(block) {
	if (block.diff === null) return `- Diff: ${absentValue(block.nullReasons.diff)}`;
	const { files, added, removed } = block.diff;
	return `- Diff: ${files} ficheros, +${added} / -${removed}`;
}

function verdictLine(block) {
	return block.verdict === null ? `- Veredicto: ${absentValue(block.nullReasons.verdict)}` : `- Veredicto: ${block.verdict}`;
}

function byCountThenName([leftOption, leftCount], [rightOption, rightCount]) {
	return rightCount - leftCount || leftOption.localeCompare(rightOption);
}

function ctxOptionsLine(block) {
	const options = Object.entries(block.ctx?.byOption ?? {}).sort(byCountThenName);
	if (options.length === 0) return `- Opciones de ctx: ${NO_CTX_OPTIONS}`;
	return `- Opciones de ctx: ${options.map(([option, count]) => `${option} ${count}`).join(CTX_OPTION_SEPARATOR)}`;
}

export function postMergeBugsLine(bugs) {
	const ids = bugs.length === 0 ? '' : ` (${bugs.join(BUG_ID_SEPARATOR)})`;
	return `${POST_MERGE_BUGS_PREFIX} ${bugs.length}${ids}`;
}

function postMergeLines(block) {
	const bugs = block.quality?.postMerge?.bugs;
	return Array.isArray(bugs) ? [postMergeBugsLine(bugs)] : [];
}

function budgetLines(block, costs, budget) {
	const total = costs?.total;
	if (!isOverBudget(block.size, total?.dollars, budget)) return [];
	const threshold = formatDollars(budgetThreshold(budget, block.size));
	return [`- Presupuesto: excedido — coste ${formatTotalDollars(total)}, umbral ${threshold} (tamaño ${block.size})`];
}

function bulletLines(block, costs, budget) {
	return [
		`- Contadores: ${keyValues(Object.entries(block.counts))}`,
		diffLine(block),
		`- Reanudada: ${block.resumed === true ? RESUMED_YES : RESUMED_NO}`,
		verdictLine(block),
		`- Aprobaciones: ${block.approvals.count} (espera ${block.approvals.waitMinutes} min)`,
		`${QUALITY_SIGNALS_PREFIX} ${keyValues(QUALITY_KEYS.map((key) => [key, block.quality[key]]))}`,
		...postMergeLines(block),
		...budgetLines(block, costs, budget),
		ctxOptionsLine(block),
	].join('\n');
}

export function renderMetricsSection(block, costs = null, budget = null, heading = resolveProjectKey(loadRepositoryBinding(), SECTION_HEADING_KEY)) {
	const parts = [
		`## ${heading}`,
		phasesTable(block.phases),
		...(block.rounds.length === 0 ? [] : [roundsTable(block.rounds)]),
		bulletLines(block, costs, budget),
		renderTokensTable(block.tokens, costs).replace(TRAILING_NEWLINE, ''),
		renderRunMetricsComment(block),
	];
	return `${parts.join(BLOCK_SEPARATOR)}\n`;
}
