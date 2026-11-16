import { parseJsonLines } from '../hooks/lib/json-lines.mjs';
import { AGENT_EVENT, SESSION_EVENT } from '../hooks/lib/usage-log.mjs';
import { loadRepositoryBinding, resolveProjectKey } from './project-binding.mjs';
import { metricsLabelsOf } from './run-metrics-labels.mjs';

export const PHASES = ['plan', 'implement', 'verify', 'review', 'curate', 'deliver', 'ci'];
export const EMPTY_CELL = '—';
const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheCreation'];
const LEADER_ROLE = 'leader';
const AUXILIARY_ROLE = 'auxiliary';
const AUXILIARY_QUERY_SOURCE = 'auxiliary';
const NOT_MEASURED_CODEX = 'Codex';
const NOT_MEASURED_TEXT_KEY = 'reports.texts.not_measured';
const NOT_MEASURED_REASON_PLACEHOLDER = '<reason>';
const CACHE_RATIO_FACTOR = 1000;
const PERCENT = 100;
const MILESTONE_LINE = new RegExp(`^(${PHASES.join('|')}) (start|end) (\\S+)$`);
export const MILESTONE_START = 'start';
const TOKEN_TABLE_HEADER_RULE = '|---|---|---|---|---|---|---|---|';
const TOTAL_LABEL = 'total';
const BLANK_LINE_BREAK = '\n\n';
const TOKENS_PER_PRICE_UNIT = 1_000_000;
const COST_PRICE_FIELDS = { input: 'input', output: 'output', cacheRead: 'cacheRead', cacheCreation: 'cacheWrite' };

export function repositoryMetricsLabels() {
	return metricsLabelsOf(loadRepositoryBinding());
}

export function tokenTextsOf(binding) {
	return { notMeasured: resolveProjectKey(binding, NOT_MEASURED_TEXT_KEY), labels: metricsLabelsOf(binding) };
}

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

export function roleOf(event, agentTypes, unknownLabel) {
	if (isAuxiliaryQuery(event)) return AUXILIARY_ROLE;
	if (!hasAgentId(event)) return LEADER_ROLE;
	return agentTypes.get(agentKeyOf(event)) ?? unknownLabel;
}

function modelOf(event, unknownLabel) {
	return typeof event.model === 'string' && event.model !== '' ? event.model : unknownLabel;
}

export function collectRunEvents({ events, sessionLog, metricsText, codex, labels = repositoryMetricsLabels() }) {
	if (codex === true) return { unmeasuredReason: NOT_MEASURED_CODEX };
	if (!Array.isArray(events)) return { unmeasuredReason: labels.no_receiver };
	const records = parseJsonLines(sessionLog ?? '');
	const sessions = new Set(records.filter((record) => record.event === SESSION_EVENT).map((record) => record.session));
	if (sessions.size === 0) return { unmeasuredReason: labels.no_sessions };
	const milestones = parseMilestones(metricsText);
	const runEvents = events.filter(
		(event) => event !== null && typeof event === 'object' && sessions.has(event.sessionId) && !isBeforeFirstMilestone(event, milestones),
	);
	if (runEvents.length === 0) return { unmeasuredReason: labels.telemetry_off };
	return { unmeasuredReason: null, runEvents, milestones, agentTypes: agentTypesOf(records), unknownLabel: labels.unknown };
}

export function summarizeCollectedRun({ unmeasuredReason, runEvents, milestones, agentTypes, unknownLabel }) {
	if (unmeasuredReason !== null) return unmeasuredTokens(unmeasuredReason);
	return {
		total: bucketOf(runEvents),
		byRole: bucketsBy(runEvents, (event) => roleOf(event, agentTypes, unknownLabel)),
		byPhase: bucketsBy(runEvents, (event) => phaseOf(event, milestones)),
		byModel: bucketsBy(runEvents, (event) => modelOf(event, unknownLabel)),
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

function pricedModelsOf(events, prices, unknownLabel) {
	return Object.entries(bucketsBy(events, (event) => modelOf(event, unknownLabel))).map(([model, bucket]) => ({ bucket, price: priceOf(model, prices) }));
}

function dollarsOf(pricedModels) {
	return pricedModels.reduce((sum, { bucket, price }) => sum + bucketCost(bucket, price), 0);
}

function isPriced({ price }) {
	return price !== null;
}

function rowCost(events, prices, unknownLabel) {
	const models = pricedModelsOf(events, prices, unknownLabel);
	return models.every(isPriced) ? dollarsOf(models) : null;
}

function totalCost(events, prices, unknownLabel) {
	const models = pricedModelsOf(events, prices, unknownLabel);
	const priced = models.filter(isPriced);
	return { dollars: priced.length === 0 ? null : dollarsOf(priced), partial: priced.length < models.length };
}

function rowCostsBy(events, labelOf, prices, unknownLabel) {
	return Object.fromEntries([...groupsBy(events, labelOf)].map(([label, group]) => [label, rowCost(group, prices, unknownLabel)]));
}

export function costsOfRun(run, prices) {
	if (run.unmeasuredReason !== null) return null;
	const { runEvents, milestones, agentTypes, unknownLabel } = run;
	const unphasedEvents = runEvents.filter((event) => phaseOf(event, milestones) === null);
	return {
		byRole: rowCostsBy(runEvents, (event) => roleOf(event, agentTypes, unknownLabel), prices, unknownLabel),
		byPhase: rowCostsBy(runEvents, (event) => phaseOf(event, milestones), prices, unknownLabel),
		unphased: unphasedEvents.length === 0 ? null : rowCost(unphasedEvents, prices, unknownLabel),
		total: totalCost(runEvents, prices, unknownLabel),
	};
}

function costCell(dollars, labels) {
	return dollars === null || dollars === undefined ? labels.no_price : formatDollars(dollars);
}

export function formatTotalDollars(total, labels) {
	return total.partial ? `${formatDollars(total.dollars)} ${labels.partial}` : formatDollars(total.dollars);
}

function totalCostCell(total, labels) {
	if (total === null || total === undefined || total.dollars === null) return labels.no_price;
	return formatTotalDollars(total, labels);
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

function captionedTable(caption, label, rows, labels) {
	const header = `| ${label} | ${labels.token_columns} |`;
	return `**${caption}**${BLANK_LINE_BREAK}${[header, TOKEN_TABLE_HEADER_RULE, ...rows].join('\n')}`;
}

function phaseRowsOf(tokens, costs, labels) {
	const phaseRows = PHASES.filter((phase) => isTokenBucket(tokens.byPhase?.[phase])).map((phase) =>
		tokenRow(phase, tokens.byPhase[phase], costCell(costs?.byPhase?.[phase], labels)),
	);
	const unphased = unphasedBucket(tokens);
	return bucketTotal(unphased) === 0 ? phaseRows : [...phaseRows, tokenRow(labels.no_phase, unphased, costCell(costs?.unphased, labels))];
}

export function renderTokensTable(tokens, costs = null, { notMeasured, labels } = tokenTextsOf(loadRepositoryBinding())) {
	if (!isTokenBucket(tokens?.total)) {
		return `Tokens: ${notMeasured.replace(NOT_MEASURED_REASON_PLACEHOLDER, tokens?.unmeasuredReason ?? labels.telemetry_off)}\n`;
	}
	const totalRow = tokenRow(TOTAL_LABEL, tokens.total, totalCostCell(costs?.total, labels));
	const roleRows = Object.entries(tokens.byRole ?? {}).map(([role, bucket]) => tokenRow(role, bucket, costCell(costs?.byRole?.[role], labels)));
	const tables = [
		captionedTable(labels.tokens_by_role, labels.role, [...roleRows, totalRow], labels),
		captionedTable(labels.tokens_by_phase, labels.phase, [...phaseRowsOf(tokens, costs, labels), totalRow], labels),
	];
	return `${tables.join(BLANK_LINE_BREAK)}\n`;
}
