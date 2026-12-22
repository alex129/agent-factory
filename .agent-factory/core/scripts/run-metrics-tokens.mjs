// biome-ignore lint/style/noExcessiveLinesPerFile: pre-existing: removed by the refactor issue
import { parseJsonLines } from '../hooks/lib/json-lines.mjs';
import { AGENT_EVENT, SESSION_EVENT } from '../hooks/lib/usage-log.mjs';

export const PHASES = ['plan', 'implement', 'verify', 'review', 'deliver'];
export const EMPTY_CELL = '—';
export const MINUTE_MS = 60_000;
const ONE_DECIMAL_FACTOR = 10;
const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheCreation'];
const ORCHESTRATOR_ROLE = 'orchestrator';
const AUXILIARY_ROLE = 'auxiliary';
const UNKNOWN_LABEL = 'desconocido';
const MODEL_ALIASES = ['opus', 'sonnet', 'haiku'];
const AUXILIARY_QUERY_SOURCE = 'auxiliary';
const NOT_MEASURED_CODEX = 'Codex';
const NOT_MEASURED_NO_RECEIVER = 'receptor no disponible';
const NOT_MEASURED_NO_SESSIONS = 'sin sesiones';
const NOT_MEASURED_TELEMETRY_OFF = 'telemetría no activada';
const CACHE_RATIO_FACTOR = 1000;
const PERCENT = 100;
const MILESTONE_LINE = /^\S+ (?:start|end) (\S+)$/;
const PHASE_MILESTONE_LINE = new RegExp(`^(${PHASES.join('|')}) (start|end) (\\S+)$`);
export const MILESTONE_START = 'start';
const TOKEN_TABLE_COLUMNS = ['agentes', 'entrada', 'salida', 'lectura caché', 'escritura caché', '% caché', 'total', 'coste'];
const TOKEN_TABLE_HEADER_RULE = '|---|---|---|---|---|---|---|---|---|';
const ROLE_TABLE = { caption: '**Tokens por rol**', label: 'rol' };
const TOTAL_LABEL = 'total';
const NO_PRICE = 'sin precio';
const PARTIAL_COST_SUFFIX = ' (parcial)';
const BLANK_LINE_BREAK = '\n\n';
const TOKENS_PER_PRICE_UNIT = 1_000_000;
const COST_PRICE_FIELDS = { input: 'input', output: 'output', cacheRead: 'cacheRead', cacheCreation: 'cacheWrite' };

export function numberOrZero(value) {
	return Number.isFinite(value) ? value : 0;
}

export function roundToOneDecimal(value) {
	return Math.round(value * ONE_DECIMAL_FACTOR) / ONE_DECIMAL_FACTOR;
}

export function isTokenBucket(value) {
	return value !== null && typeof value === 'object';
}

export function contextSize(event) {
	return numberOrZero(event.input) + numberOrZero(event.cacheRead) + numberOrZero(event.cacheCreation);
}

export function bucketTotal(bucket) {
	return TOKEN_FIELDS.reduce((sum, field) => sum + numberOrZero(bucket[field]), 0);
}

export function formatCachePercent(ratio) {
	return ratio === null ? EMPTY_CELL : `${(ratio * PERCENT).toFixed(1)}%`;
}

function unmeasuredTokens(reason) {
	return { total: null, byRole: null, byModel: null, unmeasuredReason: reason };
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
		groups.set(label, [...(groups.get(label) ?? []), event]);
	}
	return groups;
}

export function bucketsBy(events, labelOf) {
	return Object.fromEntries([...groupsBy(events, labelOf)].map(([label, group]) => [label, bucketOf(group)]));
}

function milestoneTime(line) {
	const match = MILESTONE_LINE.exec(line.trim());
	const time = match === null ? Number.NaN : Date.parse(match[1]);
	return Number.isFinite(time) ? time : null;
}

function firstMilestoneOf(metricsText) {
	const times = (metricsText ?? '')
		.split('\n')
		.map(milestoneTime)
		.filter((time) => time !== null);
	return times.length === 0 ? null : Math.min(...times);
}

function isBeforeFirstMilestone(event, firstMilestone) {
	return firstMilestone !== null && Date.parse(event.timestamp) < firstMilestone;
}

export function parseMilestoneLine(line) {
	const match = PHASE_MILESTONE_LINE.exec(line.trim());
	const time = match === null ? Number.NaN : Date.parse(match[3]);
	if (!Number.isFinite(time)) return null;
	const [, phase, edge, at] = match;
	return { phase, edge, at, time };
}

export function timeOf(event) {
	return Date.parse(event.timestamp);
}

export function chronological(events) {
	return [...events].sort((left, right) => {
		const [leftTime, rightTime] = [timeOf(left), timeOf(right)];
		if (leftTime < rightTime) return -1;
		return leftTime > rightTime ? 1 : 0;
	});
}

function agentKey(session, agentId) {
	return JSON.stringify([session, agentId]);
}

function agentTypesOf(records) {
	return new Map(
		records.filter((record) => record.event === AGENT_EVENT).map((record) => [agentKey(record.session, record.agentId), record.agentType]),
	);
}

function hasAgentId(event) {
	return typeof event.agentId === 'string' && event.agentId !== '';
}

export function isAuxiliaryQuery(event) {
	return event.querySource === AUXILIARY_QUERY_SOURCE;
}

export function roleOf(event, agentTypes) {
	if (isAuxiliaryQuery(event)) return AUXILIARY_ROLE;
	if (!hasAgentId(event)) return ORCHESTRATOR_ROLE;
	return agentTypes.get(agentKey(event.sessionId, event.agentId)) ?? UNKNOWN_LABEL;
}

export function modelOf(event) {
	return typeof event.model === 'string' && event.model !== '' ? event.model : UNKNOWN_LABEL;
}

export function modelAliasOf(model) {
	return MODEL_ALIASES.find((alias) => String(model).includes(alias)) ?? UNKNOWN_LABEL;
}

export function agentsOf(events, agentTypes) {
	const agents = events.filter((event) => hasAgentId(event) && roleOf(event, agentTypes) !== AUXILIARY_ROLE);
	return new Set(agents.map((event) => agentKey(event.sessionId, event.agentId))).size;
}

function roleBucketsOf(events, agentTypes) {
	return Object.fromEntries(
		[...groupsBy(events, (event) => roleOf(event, agentTypes))].map(([role, group]) => [
			role,
			{ ...bucketOf(group), agents: agentsOf(group, agentTypes) },
		]),
	);
}

export function roleModelGroupsOf(runEvents, agentTypes) {
	const groups = new Map();
	for (const event of chronological(runEvents)) {
		const role = roleOf(event, agentTypes);
		const model = modelAliasOf(modelOf(event));
		const key = JSON.stringify([role, model]);
		const group = groups.get(key) ?? { role, model, events: [] };
		group.events.push(event);
		groups.set(key, group);
	}
	return [...groups.values()];
}

export function collectRunEvents({ events, sessionLog, metricsText, codex }) {
	if (codex === true) return { unmeasuredReason: NOT_MEASURED_CODEX };
	if (!Array.isArray(events)) return { unmeasuredReason: NOT_MEASURED_NO_RECEIVER };
	const records = parseJsonLines(sessionLog ?? '');
	const sessions = new Set(records.filter((record) => record.event === SESSION_EVENT).map((record) => record.session));
	if (sessions.size === 0) return { unmeasuredReason: NOT_MEASURED_NO_SESSIONS };
	const firstMilestone = firstMilestoneOf(metricsText);
	const runEvents = events.filter(
		(event) => event !== null && typeof event === 'object' && sessions.has(event.sessionId) && !isBeforeFirstMilestone(event, firstMilestone),
	);
	if (runEvents.length === 0) return { unmeasuredReason: NOT_MEASURED_TELEMETRY_OFF };
	return { unmeasuredReason: null, runEvents, agentTypes: agentTypesOf(records) };
}

export function summarizeCollectedRun({ unmeasuredReason, runEvents, agentTypes }) {
	if (unmeasuredReason !== null) return unmeasuredTokens(unmeasuredReason);
	return {
		total: bucketOf(runEvents),
		byRole: roleBucketsOf(runEvents, agentTypes),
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
	return hasEveryRate(price) ? price : null;
}

function hasEveryRate(rates) {
	return Object.values(COST_PRICE_FIELDS).every((field) => Number.isFinite(rates?.[field]));
}

function isLongContextTier(tier) {
	return hasEveryRate(tier) && Number.isFinite(tier.threshold);
}

function requestRates(event, price) {
	const tier = price.longContext;
	return isLongContextTier(tier) && contextSize(event) > tier.threshold ? tier : price;
}

function requestsCost(events, price) {
	return events.reduce((sum, event) => sum + bucketCost(event, requestRates(event, price)), 0);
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
	return [...groupsBy(events, modelOf)].map(([model, modelEvents]) => ({ events: modelEvents, price: priceOf(model, prices) }));
}

function dollarsOf(pricedModels) {
	return pricedModels.reduce((sum, { events, price }) => sum + requestsCost(events, price), 0);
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
	const { runEvents, agentTypes } = run;
	return {
		byRole: rowCostsBy(runEvents, (event) => roleOf(event, agentTypes), prices),
		byRoleModel: roleModelGroupsOf(runEvents, agentTypes).map(({ events }) => rowCost(events, prices)),
		total: totalCost(runEvents, prices),
	};
}

function costCell(dollars) {
	return dollars === null || dollars === undefined ? NO_PRICE : formatDollars(dollars);
}

export function totalCostCell(total) {
	if (total === null || total === undefined || total.dollars === null) return NO_PRICE;
	return total.partial ? `${formatDollars(total.dollars)}${PARTIAL_COST_SUFFIX}` : formatDollars(total.dollars);
}

function tokenRow(label, bucket, cost) {
	const cells = [
		label,
		Number.isFinite(bucket.agents) ? String(bucket.agents) : EMPTY_CELL,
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

export function renderTokensTable(tokens, costs = null) {
	if (!isTokenBucket(tokens?.total)) return `Tokens: no medido (${tokens?.unmeasuredReason ?? NOT_MEASURED_TELEMETRY_OFF})\n`;
	const totalRow = tokenRow(TOTAL_LABEL, tokens.total, totalCostCell(costs?.total));
	const roleRows = Object.entries(tokens.byRole ?? {}).map(([role, bucket]) => tokenRow(role, bucket, costCell(costs?.byRole?.[role])));
	return `${captionedTable(ROLE_TABLE, [...roleRows, totalRow])}\n`;
}
