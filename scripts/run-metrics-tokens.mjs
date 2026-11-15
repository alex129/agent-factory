import { parseJsonLines } from '../hooks/lib/json-lines.mjs';
import { AGENT_EVENT, SESSION_EVENT } from '../hooks/lib/usage-log.mjs';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';

export const PHASES = ['plan', 'implement', 'verify', 'review', 'curate', 'deliver', 'ci'];
export const EMPTY_CELL = '—';
const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheCreation'];
const LEADER_ROLE = 'leader';
const AUXILIARY_ROLE = 'auxiliary';
const UNKNOWN_LABEL = 'desconocido';
const AUXILIARY_QUERY_SOURCE = 'auxiliary';
const NOT_MEASURED_CODEX = 'Codex';
const NOT_MEASURED_NO_RECEIVER = 'receptor no disponible';
const NOT_MEASURED_NO_SESSIONS = 'sin sesiones';
const NOT_MEASURED_TELEMETRY_OFF = 'telemetría no activada';
const NOT_MEASURED_TEXT_KEY = 'reports.texts.not_measured';
const NOT_MEASURED_REASON_PLACEHOLDER = '<reason>';
const CACHE_RATIO_FACTOR = 1000;
const PERCENT = 100;
const MILESTONE_LINE = new RegExp(`^(${PHASES.join('|')}) (start|end) (\\S+)$`);
export const MILESTONE_START = 'start';
const TOKEN_TABLE_COLUMNS = ['entrada', 'salida', 'lectura caché', 'escritura caché', '% caché', 'total', 'coste'];
const TOKEN_TABLE_HEADER_RULE = '|---|---|---|---|---|---|---|---|';
const ROLE_TABLE = { caption: '**Tokens por rol**', label: 'rol' };
const PHASE_TABLE = { caption: '**Tokens por fase**', label: 'fase' };
const TOTAL_LABEL = 'total';
const UNPHASED_LABEL = 'sin fase';
const NO_PRICE = 'sin precio';
const PARTIAL_COST_SUFFIX = ' (parcial)';
const BLANK_LINE_BREAK = '\n\n';
const TOKENS_PER_PRICE_UNIT = 1_000_000;
const COST_PRICE_FIELDS = { input: 'input', output: 'output', cacheRead: 'cacheRead', cacheCreation: 'cacheWrite' };

export function numberOrZero(value) {
	return Number.isFinite(value) ? value : 0;
}

export function isTokenBucket(value) {
	return value !== null && typeof value === 'object';
}

export function bucketTotal(bucket) {
	return TOKEN_FIELDS.reduce((sum, field) => sum + numberOrZero(bucket[field]), 0);
}

export function formatCachePercent(ratio) {
	return ratio === null ? EMPTY_CELL : `${(ratio * PERCENT).toFixed(1)}%`;
}

function unmeasuredTokens(reason) {
	return { total: null, byRole: null, byPhase: null, byModel: null, unmeasuredReason: reason };
}

function cacheRatio({ input, cacheRead, cacheCreation }) {
	const denominator = input + cacheRead + cacheCreation;
	return denominator === 0 ? null : Math.round((cacheRead / denominator) * CACHE_RATIO_FACTOR) / CACHE_RATIO_FACTOR;
}

export function bucketOf(events) {
	const sums = Object.fromEntries(TOKEN_FIELDS.map((field) => [field, events.reduce((sum, event) => sum + numberOrZero(event[field]), 0)]));
	return { ...sums, cacheRatio: cacheRatio(sums) };
}

function groupsBy(events, labelOf) {
	const groups = new Map();
	for (const event of events) {
		const label = labelOf(event);
		if (label === null) continue;
		groups.set(label, [...(groups.get(label) ?? []), event]);
	}
	return groups;
}

export function bucketsBy(events, labelOf) {
	return Object.fromEntries([...groupsBy(events, labelOf)].map(([label, group]) => [label, bucketOf(group)]));
}

function nextStartAfter(spans, start) {
	return Math.min(...spans.map((span) => span.start).filter((later) => later > start));
}

function closedSpansFirst(spans) {
	const closed = spans.filter((span) => span.end !== null);
	const open = spans.filter((span) => span.end === null).map((span) => ({ ...span, end: nextStartAfter(spans, span.start) }));
	return [...closed, ...open];
}

export function parseMilestoneLine(line) {
	const match = MILESTONE_LINE.exec(line.trim());
	const time = match === null ? Number.NaN : Date.parse(match[3]);
	if (!Number.isFinite(time)) return null;
	const [, phase, edge, at] = match;
	return { phase, edge, at, time };
}

function parseMilestones(metricsText) {
	const spans = [];
	const times = [];
	for (const line of (metricsText ?? '').split('\n')) {
		const milestone = parseMilestoneLine(line);
		if (milestone === null) continue;
		const { phase, edge, time: at } = milestone;
		times.push(at);
		if (edge === MILESTONE_START) {
			spans.push({ phase, start: at, end: null });
			continue;
		}
		const open = spans.findLast((span) => span.phase === phase && span.end === null);
		if (open !== undefined) open.end = at;
	}
	return { spans: closedSpansFirst(spans), firstMilestone: times.length === 0 ? null : Math.min(...times) };
}

function isBeforeFirstMilestone(event, { firstMilestone }) {
	return firstMilestone !== null && Date.parse(event.timestamp) < firstMilestone;
}

export function spanAt(time, { spans }) {
	return spans.find((span) => time >= span.start && time < span.end) ?? null;
}

export function phaseOf(event, milestones) {
	return spanAt(Date.parse(event.timestamp), milestones)?.phase ?? null;
}

function agentKey(session, agentId) {
	return JSON.stringify([session, agentId]);
}

function agentTypesOf(records) {
	return new Map(
		records.filter((record) => record.event === AGENT_EVENT).map((record) => [agentKey(record.session, record.agentId), record.agentType]),
	);
}

export function hasAgentId(event) {
	return typeof event.agentId === 'string' && event.agentId !== '';
}

export function isAuxiliaryQuery(event) {
	return event.querySource === AUXILIARY_QUERY_SOURCE;
}

export function agentKeyOf(event) {
	return agentKey(event.sessionId, event.agentId);
}

export function roleOf(event, agentTypes) {
	if (isAuxiliaryQuery(event)) return AUXILIARY_ROLE;
	if (!hasAgentId(event)) return LEADER_ROLE;
	return agentTypes.get(agentKeyOf(event)) ?? UNKNOWN_LABEL;
}

function modelOf(event) {
	return typeof event.model === 'string' && event.model !== '' ? event.model : UNKNOWN_LABEL;
}

export function collectRunEvents({ events, sessionLog, metricsText, codex }) {
	if (codex === true) return { unmeasuredReason: NOT_MEASURED_CODEX };
	if (!Array.isArray(events)) return { unmeasuredReason: NOT_MEASURED_NO_RECEIVER };
	const records = parseJsonLines(sessionLog ?? '');
	const sessions = new Set(records.filter((record) => record.event === SESSION_EVENT).map((record) => record.session));
	if (sessions.size === 0) return { unmeasuredReason: NOT_MEASURED_NO_SESSIONS };
	const milestones = parseMilestones(metricsText);
	const runEvents = events.filter(
		(event) => event !== null && typeof event === 'object' && sessions.has(event.sessionId) && !isBeforeFirstMilestone(event, milestones),
	);
	if (runEvents.length === 0) return { unmeasuredReason: NOT_MEASURED_TELEMETRY_OFF };
	return { unmeasuredReason: null, runEvents, milestones, agentTypes: agentTypesOf(records) };
}

export function summarizeCollectedRun({ unmeasuredReason, runEvents, milestones, agentTypes }) {
	if (unmeasuredReason !== null) return unmeasuredTokens(unmeasuredReason);
	return {
		total: bucketOf(runEvents),
		byRole: bucketsBy(runEvents, (event) => roleOf(event, agentTypes)),
		byPhase: bucketsBy(runEvents, (event) => phaseOf(event, milestones)),
		byModel: bucketsBy(runEvents, modelOf),
		unmeasuredReason: null,
	};
}

export function summarizeTokens(input) {
	return summarizeCollectedRun(collectRunEvents(input));
}

export function priceOf(model, prices) {
	const [prefix] = Object.keys(prices?.models ?? {})
		.filter((candidate) => model.startsWith(candidate))
		.sort((left, right) => right.length - left.length);
	if (prefix === undefined) return null;
	const price = prices.models[prefix];
	return Object.values(COST_PRICE_FIELDS).every((field) => Number.isFinite(price?.[field])) ? price : null;
}

export function bucketCost(bucket, price) {
	return Object.entries(COST_PRICE_FIELDS).reduce(
		(sum, [tokenField, priceField]) => sum + (numberOrZero(bucket[tokenField]) * price[priceField]) / TOKENS_PER_PRICE_UNIT,
		0,
	);
}

export function formatDollars(dollars) {
	return dollars === null ? EMPTY_CELL : `$${dollars.toFixed(2)}`;
}

function pricedModelsOf(events, prices) {
	return Object.entries(bucketsBy(events, modelOf)).map(([model, bucket]) => ({ bucket, price: priceOf(model, prices) }));
}

function dollarsOf(pricedModels) {
	return pricedModels.reduce((sum, { bucket, price }) => sum + bucketCost(bucket, price), 0);
}

function isPriced({ price }) {
	return price !== null;
}

function rowCost(events, prices) {
	const models = pricedModelsOf(events, prices);
	return models.every(isPriced) ? dollarsOf(models) : null;
}

function totalCost(events, prices) {
	const models = pricedModelsOf(events, prices);
	const priced = models.filter(isPriced);
	return { dollars: priced.length === 0 ? null : dollarsOf(priced), partial: priced.length < models.length };
}

function rowCostsBy(events, labelOf, prices) {
	return Object.fromEntries([...groupsBy(events, labelOf)].map(([label, group]) => [label, rowCost(group, prices)]));
}

export function costsOfRun(run, prices) {
	if (run.unmeasuredReason !== null) return null;
	const { runEvents, milestones, agentTypes } = run;
	const unphasedEvents = runEvents.filter((event) => phaseOf(event, milestones) === null);
	return {
		byRole: rowCostsBy(runEvents, (event) => roleOf(event, agentTypes), prices),
		byPhase: rowCostsBy(runEvents, (event) => phaseOf(event, milestones), prices),
		unphased: unphasedEvents.length === 0 ? null : rowCost(unphasedEvents, prices),
		total: totalCost(runEvents, prices),
	};
}

function costCell(dollars) {
	return dollars === null || dollars === undefined ? NO_PRICE : formatDollars(dollars);
}

export function formatTotalDollars(total) {
	return total.partial ? `${formatDollars(total.dollars)}${PARTIAL_COST_SUFFIX}` : formatDollars(total.dollars);
}

function totalCostCell(total) {
	if (total === null || total === undefined || total.dollars === null) return NO_PRICE;
	return formatTotalDollars(total);
}

function unphasedBucket(tokens) {
	const phaseBuckets = Object.values(tokens.byPhase ?? {}).filter(isTokenBucket);
	const sums = Object.fromEntries(
		TOKEN_FIELDS.map((field) => [
			field,
			numberOrZero(tokens.total[field]) - phaseBuckets.reduce((sum, bucket) => sum + numberOrZero(bucket[field]), 0),
		]),
	);
	return { ...sums, cacheRatio: cacheRatio(sums) };
}

function tokenRow(label, bucket, cost) {
	const cells = [
		label,
		...TOKEN_FIELDS.map((field) => String(bucket[field])),
		formatCachePercent(bucket.cacheRatio),
		String(bucketTotal(bucket)),
		cost,
	];
	return `| ${cells.join(' | ')} |`;
}

function captionedTable({ caption, label }, rows) {
	const header = `| ${[label, ...TOKEN_TABLE_COLUMNS].join(' | ')} |`;
	return `${caption}${BLANK_LINE_BREAK}${[header, TOKEN_TABLE_HEADER_RULE, ...rows].join('\n')}`;
}

function phaseRowsOf(tokens, costs) {
	const phaseRows = PHASES.filter((phase) => isTokenBucket(tokens.byPhase?.[phase])).map((phase) =>
		tokenRow(phase, tokens.byPhase[phase], costCell(costs?.byPhase?.[phase])),
	);
	const unphased = unphasedBucket(tokens);
	return bucketTotal(unphased) === 0 ? phaseRows : [...phaseRows, tokenRow(UNPHASED_LABEL, unphased, costCell(costs?.unphased))];
}

export function renderTokensTable(tokens, costs = null, notMeasured = resolveProjectKey(loadRepositoryBinding(), NOT_MEASURED_TEXT_KEY)) {
	if (!isTokenBucket(tokens?.total)) {
		return `Tokens: ${notMeasured.replace(NOT_MEASURED_REASON_PLACEHOLDER, tokens?.unmeasuredReason ?? NOT_MEASURED_TELEMETRY_OFF)}\n`;
	}
	const totalRow = tokenRow(TOTAL_LABEL, tokens.total, totalCostCell(costs?.total));
	const roleRows = Object.entries(tokens.byRole ?? {}).map(([role, bucket]) => tokenRow(role, bucket, costCell(costs?.byRole?.[role])));
	const tables = [captionedTable(ROLE_TABLE, [...roleRows, totalRow]), captionedTable(PHASE_TABLE, [...phaseRowsOf(tokens, costs), totalRow])];
	return `${tables.join(BLANK_LINE_BREAK)}\n`;
}
