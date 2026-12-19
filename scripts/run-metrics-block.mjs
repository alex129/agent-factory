import {
	agentsOf,
	bucketOf,
	bucketsBy,
	chronological,
	collectRunEvents,
	contextSize,
	isAuxiliaryQuery,
	MILESTONE_START,
	MINUTE_MS,
	modelAliasOf,
	modelOf,
	PHASES,
	parseMilestoneLine,
	roleModelGroupsOf,
	roundToOneDecimal,
	summarizeCollectedRun,
	timeOf,
} from './run-metrics-tokens.mjs';

const SCHEMA_VERSION = 5;
const IDENTITY_KEYS = ['issue', 'change', 'lane', 'size', 'context', 'harnessVersion'];
const ENVIRONMENTS_KEY = 'environments';
const COUNT_KEYS = ['fixRounds', 'verificationFailures'];
const DERIVED_COUNT_KEYS = ['reviewRounds', 'decisions', 'doubts', 'followUps'];
const ENTRY_LINE = /^(decision|followup|doubt) ([dfq]\d+)$/;
const CLOSE_LINE = /^close ([dfq]\d+) \S+$/;
const VERDICT_KEY = 'verdict';
const END_REASON_KEY = 'end';
const KEY_VALUE_LINE = /^(\S+) (.+)$/;
const INTEGER_TEXT = /^\d+$/;
const ENVIRONMENT_SEPARATOR = /[\s,]+/;
const ROUND_EDGE_LINE = /^round (\d+) (\S+) (start|end) (\S+)$/;
const ROUND_FINDINGS_LINE = /^round (\d+) findings critical=(\d+) warning=(\d+) confirmed=(\d+) refuted=(\d+)$/;
const ROUND_LENS_LINE = /^round (\d+) lens (\S+) critical=(\d+) warning=(\d+)$/;
const IDLE_GAP_MS = 10 * MINUTE_MS;
const COMMENT_CLOSE_CHARACTER = '>';
const ESCAPED_COMMENT_CLOSE_CHARACTER = '\\u003e';
const NOT_OBSERVED_REASON = 'no observado';
const NOT_RECORDED_REASON = 'no registrado';
const NOT_MEASURED_REASON = 'no medido';
const UNREADABLE_EVENTS_LOG_REASON = 'registro de eventos no legible';
const NO_AGENT_REQUEST_REASON = 'el agente no tiene peticiones en el registro de eventos';
const NULL_FIELD_REASONS = {
	issue: NOT_RECORDED_REASON,
	change: NOT_RECORDED_REASON,
	lane: NOT_RECORDED_REASON,
	size: 'sin tamaño',
	environments: NOT_RECORDED_REASON,
	context: NOT_RECORDED_REASON,
	harnessVersion: NOT_RECORDED_REASON,
	verdict: 'sin veredicto',
	endReason: NOT_RECORDED_REASON,
};
const METRICS_LINE_READERS = [readMilestoneLine, readRoundLine, readKeyValueLine];

function emptyMetrics() {
	return {
		...Object.fromEntries(IDENTITY_KEYS.map((key) => [key, null])),
		environments: null,
		verdict: null,
		endReason: null,
		phases: Object.fromEntries(PHASES.map((phase) => [phase, { start: null, end: null }])),
		counts: Object.fromEntries([...COUNT_KEYS, ...DERIVED_COUNT_KEYS].map((key) => [key, 0])),
		rounds: new Map(),
	};
}

function readMilestoneLine(metrics, line) {
	const milestone = parseMilestoneLine(line);
	if (milestone === null) return false;
	const { phase, edge, at } = milestone;
	const span = metrics.phases[phase];
	if (edge !== MILESTONE_START) span.end = at;
	else if (span.start === null) span.start = at;
	return true;
}

function roundEntry(metrics, number) {
	const n = Number(number);
	if (!metrics.rounds.has(n)) {
		metrics.rounds.set(n, { n, kind: null, start: null, end: null, critical: 0, warning: 0, confirmedCritical: 0, refuted: 0, byLens: {} });
	}
	return metrics.rounds.get(n);
}

function readRoundLine(metrics, line) {
	const findings = ROUND_FINDINGS_LINE.exec(line);
	if (findings !== null) {
		const [, number, critical, warning, confirmed, refuted] = findings;
		Object.assign(roundEntry(metrics, number), {
			critical: Number(critical),
			warning: Number(warning),
			confirmedCritical: Number(confirmed),
			refuted: Number(refuted),
		});
		return true;
	}
	const lens = ROUND_LENS_LINE.exec(line);
	if (lens !== null) {
		const [, number, name, critical, warning] = lens;
		roundEntry(metrics, number).byLens[name] = { critical: Number(critical), warning: Number(warning) };
		return true;
	}
	const edge = ROUND_EDGE_LINE.exec(line);
	if (edge === null) return false;
	const [, number, kind, side, at] = edge;
	const round = roundEntry(metrics, number);
	round.kind = kind;
	if (side !== MILESTONE_START) round.end = at;
	else if (round.start === null) round.start = at;
	return true;
}

function readKeyValueLine(metrics, line) {
	const match = KEY_VALUE_LINE.exec(line);
	if (match === null) return false;
	const [, key, value] = match;
	if (COUNT_KEYS.includes(key) && INTEGER_TEXT.test(value)) metrics.counts[key] = Number(value);
	else if (key === VERDICT_KEY) metrics.verdict = value;
	else if (key === END_REASON_KEY) metrics.endReason = value;
	else if (key === ENVIRONMENTS_KEY) metrics.environments = value.split(ENVIRONMENT_SEPARATOR).filter((environment) => environment !== '');
	else if (IDENTITY_KEYS.includes(key)) metrics[key] = value;
	return true;
}

export function registeredEntries(text) {
	const lines = (text ?? '').split('\n').map((line) => line.trim());
	const closed = new Set(lines.map((line) => CLOSE_LINE.exec(line)?.[1]).filter(Boolean));
	return lines
		.map((line) => ENTRY_LINE.exec(line))
		.filter((match) => match !== null)
		.map(([, kind, id]) => ({ kind, id, closed: closed.has(id) }));
}

export function parseMetricsFile(text) {
	const metrics = emptyMetrics();
	const lines = (text ?? '').split('\n').map((line) => line.trim());
	for (const line of lines) METRICS_LINE_READERS.some((read) => read(metrics, line));
	const entries = registeredEntries(text);
	metrics.counts.reviewRounds = [...metrics.rounds.values()].filter((round) => round.end !== null).length;
	metrics.counts.decisions = entries.filter(({ kind }) => kind === 'decision').length;
	metrics.counts.doubts = entries.filter(({ kind, closed }) => kind === 'doubt' && !closed).length;
	metrics.counts.followUps = entries.filter(({ kind, closed }) => kind === 'followup' && !closed).length;
	return { ...metrics, rounds: [...metrics.rounds.values()].sort((left, right) => left.n - right.n) };
}

function unmeasuredAgentContext(agentId, threshold, reason) {
	return { agentId, requests: 0, lastContext: null, peakContext: null, threshold, overThreshold: null, reason };
}

export function agentContextUsage({ events, agentId, threshold }) {
	if (events === null) return unmeasuredAgentContext(agentId, threshold, UNREADABLE_EVENTS_LOG_REASON);
	const requests = chronological(events.filter((event) => event?.agentId === agentId && !isAuxiliaryQuery(event)));
	if (requests.length === 0) return unmeasuredAgentContext(agentId, threshold, NO_AGENT_REQUEST_REASON);
	const lastContext = contextSize(requests.at(-1));
	return {
		agentId,
		requests: requests.length,
		lastContext,
		peakContext: Math.max(...requests.map(contextSize)),
		threshold,
		overThreshold: lastContext > threshold,
	};
}

function idleMinutesOf(span, runEvents) {
	const start = Date.parse(span.start);
	const end = Date.parse(span.end);
	if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
	const times = runEvents
		.map(timeOf)
		.filter((time) => time >= start && time < end)
		.sort((left, right) => left - right);
	const edges = [start, ...times, end];
	const idle = edges.slice(1).reduce((sum, time, index) => {
		const gap = time - edges[index];
		return gap > IDLE_GAP_MS ? sum + gap : sum;
	}, 0);
	return roundToOneDecimal(idle / MINUTE_MS);
}

function phasesWithIdle(phases, run) {
	return Object.fromEntries(
		PHASES.map((phase) => [
			phase,
			{ ...phases[phase], idleMinutes: run.unmeasuredReason === null ? idleMinutesOf(phases[phase], run.runEvents) : null },
		]),
	);
}

function roleModelRowOf({ role, model, events }, agentTypes) {
	return {
		role,
		model,
		requests: events.length,
		agents: agentsOf(events, agentTypes),
		peakContext: Math.max(...events.map(contextSize)),
		...bucketOf(events),
	};
}

function blockTokens(run) {
	const summary = summarizeCollectedRun(run);
	if (run.unmeasuredReason !== null) return { ...summary, byRoleModel: null };
	return {
		...summary,
		byModel: bucketsBy(run.runEvents, (event) => modelAliasOf(modelOf(event))),
		byRoleModel: roleModelGroupsOf(run.runEvents, run.agentTypes).map((group) => roleModelRowOf(group, run.agentTypes)),
	};
}

function nullReasonsOf(block, diffError) {
	const reasons = {};
	for (const [key, reason] of Object.entries(NULL_FIELD_REASONS)) {
		if (block[key] === null) reasons[key] = reason;
	}
	for (const phase of PHASES) {
		const { start, end } = block.phases[phase];
		if (start === null || end === null) reasons[`phases.${phase}`] = NOT_OBSERVED_REASON;
	}
	if (block.diff === null) reasons.diff = diffError ?? NOT_MEASURED_REASON;
	return reasons;
}

export function buildRunMetricsBlock({ metricsText, events, sessionLog, diff, diffError, codex }) {
	const metrics = parseMetricsFile(metricsText);
	const run = collectRunEvents({ events, sessionLog, metricsText, codex });
	const block = {
		v: SCHEMA_VERSION,
		issue: metrics.issue,
		change: metrics.change,
		lane: metrics.lane,
		size: metrics.size,
		environments: metrics.environments,
		context: metrics.context,
		harnessVersion: metrics.harnessVersion,
		verdict: metrics.verdict,
		endReason: metrics.endReason,
		phases: phasesWithIdle(metrics.phases, run),
		counts: metrics.counts,
		rounds: metrics.rounds,
		diff: diff ?? null,
		tokens: blockTokens(run),
	};
	return { ...block, nullReasons: nullReasonsOf(block, diffError ?? null) };
}

export function renderRunMetricsComment(block) {
	return `<!-- run-metrics ${JSON.stringify(block).replaceAll(COMMENT_CLOSE_CHARACTER, ESCAPED_COMMENT_CLOSE_CHARACTER)} -->`;
}
