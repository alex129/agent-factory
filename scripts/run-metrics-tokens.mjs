import { parseJsonLines } from '../../harness/hooks/lib/json-lines.mjs';
import { AGENT_EVENT, SESSION_EVENT } from '../../harness/hooks/lib/usage-log.mjs';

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
const CACHE_RATIO_FACTOR = 1000;
const PERCENT = 100;
export const MILESTONE_LINE = new RegExp(`^(${PHASES.join('|')}) (start|end) (\\S+)$`);
export const MILESTONE_START = 'start';
const TOKEN_TABLE_HEADER = '| rol / fase | entrada | salida | lectura caché | escritura caché | % caché | total |';
const TOKEN_TABLE_SEPARATOR = '|---|---|---|---|---|---|---|';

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

export function bucketsBy(events, labelOf) {
	const groups = new Map();
	for (const event of events) {
		const label = labelOf(event);
		if (label === null) continue;
		groups.set(label, [...(groups.get(label) ?? []), event]);
	}
	return Object.fromEntries([...groups].map(([label, group]) => [label, bucketOf(group)]));
}

function nextStartAfter(spans, start) {
	return Math.min(...spans.map((span) => span.start).filter((later) => later > start));
}

function closedSpansFirst(spans) {
	const closed = spans.filter((span) => span.end !== null);
	const open = spans.filter((span) => span.end === null).map((span) => ({ ...span, end: nextStartAfter(spans, span.start) }));
	return [...closed, ...open];
}

function parseMilestones(metricsText) {
	const spans = [];
	const times = [];
	for (const line of (metricsText ?? '').split('\n')) {
		const match = MILESTONE_LINE.exec(line.trim());
		const at = match === null ? Number.NaN : Date.parse(match[3]);
		if (!Number.isFinite(at)) continue;
		const [, phase, edge] = match;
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

export function phaseOf(event, { spans }) {
	const at = Date.parse(event.timestamp);
	const containing = spans.find((span) => at >= span.start && at < span.end);
	return containing === undefined ? null : containing.phase;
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

export function summarizeTokens(run) {
	const { unmeasuredReason, runEvents, milestones, agentTypes } = collectRunEvents(run);
	if (unmeasuredReason !== null) return unmeasuredTokens(unmeasuredReason);
	return {
		total: bucketOf(runEvents),
		byRole: bucketsBy(runEvents, (event) => roleOf(event, agentTypes)),
		byPhase: bucketsBy(runEvents, (event) => phaseOf(event, milestones)),
		byModel: bucketsBy(runEvents, modelOf),
		unmeasuredReason: null,
	};
}

function tokenRow(label, bucket) {
	const cells = [label, ...TOKEN_FIELDS.map((field) => String(bucket[field])), formatCachePercent(bucket.cacheRatio), String(bucketTotal(bucket))];
	return `| ${cells.join(' | ')} |`;
}

export function renderTokensTable(tokens) {
	if (!isTokenBucket(tokens?.total)) return `Tokens: no medido (${tokens?.unmeasuredReason ?? NOT_MEASURED_TELEMETRY_OFF})\n`;
	const roleRows = Object.entries(tokens.byRole ?? {}).map(([role, bucket]) => tokenRow(role, bucket));
	const phaseRows = PHASES.filter((phase) => isTokenBucket(tokens.byPhase?.[phase])).map((phase) => tokenRow(phase, tokens.byPhase[phase]));
	return `${[TOKEN_TABLE_HEADER, TOKEN_TABLE_SEPARATOR, ...roleRows, ...phaseRows].join('\n')}\n`;
}
