import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';
import { QUALITY_KEYS, renderRunMetricsComment } from './run-metrics-block.mjs';
import { budgetThreshold, isOverBudget } from './run-metrics-budget.mjs';
import { MINUTE_MS, roundToOneDecimal, spanDuration } from './run-metrics-time.mjs';
import { EMPTY_CELL, formatDollars, formatTotalDollars, PHASES, renderTokensTable, repositoryMetricsLabels, tokenTextsOf } from './run-metrics-tokens.mjs';

const SECTION_HEADING_KEY = 'reports.sections.metrics';
const BLOCK_SEPARATOR = '\n\n';
const PHASES_HEADER_RULE = '|---|---|---|---|---|';
const ROUNDS_HEADER_RULE = '|---|---|---|---|---|---|---|---|---|---|';
const ISO_TIME_START = 11;
const ISO_TIME_END = 19;
const UTC_SUFFIX = 'Z';
const LENS_SEPARATOR = ', ';
const COUNTER_SEPARATOR = ', ';
const CTX_OPTION_SEPARATOR = ' · ';
const TRAILING_NEWLINE = /\n$/;
const LINE_BREAKS = /\s*[\r\n]+\s*/g;
const BUG_ID_SEPARATOR = ', ';
const BUDGET_PLACEHOLDERS = { cost: '<cost>', threshold: '<threshold>', size: '<size>' };

const bulletPrefix = (label) => `- ${label}:`;

export function postMergeBugsPrefix(labels) {
	return bulletPrefix(labels.post_merge_bugs);
}

export function qualitySignalsPrefix(labels) {
	return bulletPrefix(labels.quality_signals);
}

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

function phasesTable(phases, labels) {
	const rows = PHASES.map((phase) => {
		const span = phases?.[phase] ?? {};
		return tableRow([phase, timeCell(span.start), timeCell(span.end), durationCell(span), numberCell(span.idleMinutes)]);
	});
	return [labels.phases_header, PHASES_HEADER_RULE, ...rows].join('\n');
}

function lensesCell(byLens) {
	const lenses = Object.entries(byLens ?? {}).map(([lens, { critical, warning }]) => `${lens} ${critical}/${warning}`);
	return lenses.length === 0 ? EMPTY_CELL : lenses.join(LENS_SEPARATOR);
}

function roundKindCell(round, labels) {
	const kind = round.kind ?? EMPTY_CELL;
	return round.resumed === true ? `${kind} ${labels.resumed_round}` : kind;
}

function roundsTable(rounds, labels) {
	const rows = rounds.map((round) =>
		tableRow([
			String(round.n),
			roundKindCell(round, labels),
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
	return [labels.rounds_header, ROUNDS_HEADER_RULE, ...rows].join('\n');
}

function keyValues(entries) {
	return entries.map(([key, value]) => `${key}=${value}`).join(COUNTER_SEPARATOR);
}

function absentValue(reason) {
	return `${EMPTY_CELL} (${String(reason).replace(LINE_BREAKS, ' ').trim()})`;
}

function diffLine(block, labels) {
	if (block.diff === null) return `${bulletPrefix(labels.diff)} ${absentValue(block.nullReasons.diff)}`;
	const { files, added, removed } = block.diff;
	return `${bulletPrefix(labels.diff)} ${files} ${labels.diff_files}, +${added} / -${removed}`;
}

function verdictLine(block, labels) {
	const verdict = block.verdict === null ? absentValue(block.nullReasons.verdict) : block.verdict;
	return `${bulletPrefix(labels.verdict)} ${verdict}`;
}

function byCountThenName([leftOption, leftCount], [rightOption, rightCount]) {
	return rightCount - leftCount || leftOption.localeCompare(rightOption);
}

function ctxOptionsLine(block, labels) {
	const options = Object.entries(block.ctx?.byOption ?? {}).sort(byCountThenName);
	const value = options.length === 0 ? labels.no_ctx_options : options.map(([option, count]) => `${option} ${count}`).join(CTX_OPTION_SEPARATOR);
	return `${bulletPrefix(labels.ctx_options)} ${value}`;
}

export function postMergeBugsLine(bugs, labels = repositoryMetricsLabels()) {
	const ids = bugs.length === 0 ? '' : ` (${bugs.join(BUG_ID_SEPARATOR)})`;
	return `${postMergeBugsPrefix(labels)} ${bugs.length}${ids}`;
}

function postMergeLines(block, labels) {
	const bugs = block.quality?.postMerge?.bugs;
	return Array.isArray(bugs) ? [postMergeBugsLine(bugs, labels)] : [];
}

function budgetLines(block, costs, budget, labels) {
	const total = costs?.total;
	if (!isOverBudget(block.size, total?.dollars, budget)) return [];
	const line = labels.budget_exceeded
		.replace(BUDGET_PLACEHOLDERS.cost, formatTotalDollars(total, labels))
		.replace(BUDGET_PLACEHOLDERS.threshold, formatDollars(budgetThreshold(budget, block.size)))
		.replace(BUDGET_PLACEHOLDERS.size, block.size);
	return [`- ${line}`];
}

function bulletLines(block, costs, budget, labels) {
	return [
		`${bulletPrefix(labels.counters)} ${keyValues(Object.entries(block.counts))}`,
		diffLine(block, labels),
		`${bulletPrefix(labels.resumed)} ${block.resumed === true ? labels.yes : labels.no}`,
		verdictLine(block, labels),
		`${bulletPrefix(labels.approvals)} ${block.approvals.count} (${labels.approvals_wait} ${block.approvals.waitMinutes} min)`,
		`${qualitySignalsPrefix(labels)} ${keyValues(QUALITY_KEYS.map((key) => [key, block.quality[key]]))}`,
		...postMergeLines(block, labels),
		...budgetLines(block, costs, budget, labels),
		ctxOptionsLine(block, labels),
	].join('\n');
}

export function repositorySectionTexts() {
	const binding = loadRepositoryBinding();
	return { ...tokenTextsOf(binding), heading: resolveProjectKey(binding, SECTION_HEADING_KEY) };
}

export function renderMetricsSection(block, costs = null, budget = null, texts = repositorySectionTexts()) {
	const { heading, labels } = texts;
	const parts = [
		`## ${heading}`,
		phasesTable(block.phases, labels),
		...(block.rounds.length === 0 ? [] : [roundsTable(block.rounds, labels)]),
		bulletLines(block, costs, budget, labels),
		renderTokensTable(block.tokens, costs, texts).replace(TRAILING_NEWLINE, ''),
		renderRunMetricsComment(block),
	];
	return `${parts.join(BLOCK_SEPARATOR)}\n`;
}
