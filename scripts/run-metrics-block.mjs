import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNonEmptyString } from '../hooks/lib/approval-log.mjs';
import { parseJsonLines } from '../hooks/lib/json-lines.mjs';
import { CTX_EVENT } from '../hooks/lib/usage-log.mjs';
import { summarizeApprovals } from './run-metrics-approvals.mjs';
import { MINUTE_MS, roundToOneDecimal } from './run-metrics-time.mjs';
import { projectLayerPaths, RUNTIME_VERSION_FILE } from './source-roots.mjs';
import {
	agentKeyOf,
	bucketOf,
	bucketsBy,
	collectRunEvents,
	hasAgentId,
	isAuxiliaryQuery,
	MILESTONE_START,
	numberOrZero,
	PHASES,
	parseMilestoneLine,
	phaseOf,
	roleOf,
	spanAt,
	summarizeCollectedRun,
} from './run-metrics-tokens.mjs';

const SCHEMA_VERSION = 4;
const IDENTITY_KEYS = ['issue', 'change', 'lane', 'size', 'context', 'harnessVersion'];
const ENVIRONMENTS_KEY = 'environments';
const COUNT_KEYS = [
	'implementerBatches',
	'testWriterBatches',
	'reviewRounds',
	'fixRounds',
	'verificationFailures',
	'decisions',
	'doubts',
	'followUps',
];
export const QUALITY_KEYS = ['ciFixRounds', 'preflightRounds', 'preflightStalls'];
const REPLAN_KEY = 'replan';
const REPLAN_TRUE = 'true';
const VERDICT_KEY = 'verdict';
const RESUMED_LINE = 'resumed';
const KEY_VALUE_LINE = /^(\S+) (.+)$/;
const INTEGER_TEXT = /^\d+$/;
const ENVIRONMENT_SEPARATOR = /[\s,]+/;
const ROUND_EDGE_LINE = /^round (\d+) (\S+) (start|end) (\S+)$/;
const ROUND_RESUMED_LINE = /^round (\d+) resumed$/;
const ROUND_FINDINGS_LINE = /^round (\d+) findings critical=(\d+) warning=(\d+) confirmed=(\d+) refuted=(\d+)$/;
const ROUND_LENS_LINE = /^round (\d+) lens (\S+) critical=(\d+) warning=(\d+)$/;
const PANEL_ROLES = new Set(['reviewer-correctness', 'reviewer-conventions', 'reviewer-security', 'reviewer-tests', 'finding-verifier']);
const AGENT_ROW_LIMIT = 60;
const IDLE_GAP_MS = 10 * MINUTE_MS;
const COMMENT_CLOSE_CHARACTER = '>';
const ESCAPED_COMMENT_CLOSE_CHARACTER = '\\u003e';
const NOT_OBSERVED_REASON = 'no observado';
const NOT_RECORDED_REASON = 'no registrado';
const NOT_MEASURED_REASON = 'no medido';
const POST_MERGE_REASON = 'reservado para una rutina posterior al merge';
export const POST_MERGE_REASON_KEY = 'quality.postMerge';
const IDLE_UNMEASURED_REASON = 'tokens no medidos';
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
};
const METRICS_LINE_READERS = [readMilestoneLine, readRoundLine, readResumedLine, readKeyValueLine];

function emptyMetrics() {
	return {
		...Object.fromEntries(IDENTITY_KEYS.map((key) => [key, null])),
		environments: null,
		resumed: false,
		verdict: null,
		phases: Object.fromEntries(PHASES.map((phase) => [phase, { start: null, end: null }])),
		counts: { ...Object.fromEntries(COUNT_KEYS.map((key) => [key, 0])), replan: false },
		quality: Object.fromEntries(QUALITY_KEYS.map((key) => [key, 0])),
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
		metrics.rounds.set(n, {
			n,
			kind: null,
			start: null,
			end: null,
			resumed: false,
			critical: 0,
			warning: 0,
			confirmedCritical: 0,
			refuted: 0,
			byLens: {},
		});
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
	const resumed = ROUND_RESUMED_LINE.exec(line);
	if (resumed !== null) {
		roundEntry(metrics, resumed[1]).resumed = true;
		return true;
	}
	const edge = ROUND_EDGE_LINE.exec(line);
	if (edge === null) return false;
	const [, number, kind, side, at] = edge;
	const round = roundEntry(metrics, number);
	round.kind = kind;
	if (side === MILESTONE_START) round.start = at;
	else round.end = at;
	return true;
}

function readResumedLine(metrics, line) {
	if (line !== RESUMED_LINE) return false;
	metrics.resumed = true;
	return true;
}

function readKeyValueLine(metrics, line) {
	const match = KEY_VALUE_LINE.exec(line);
	if (match === null) return false;
	const [, key, value] = match;
	if (COUNT_KEYS.includes(key) && INTEGER_TEXT.test(value)) metrics.counts[key] = Number(value);
	else if (QUALITY_KEYS.includes(key) && INTEGER_TEXT.test(value)) metrics.quality[key] = Number(value);
	else if (key === REPLAN_KEY) metrics.counts.replan = value === REPLAN_TRUE;
	else if (key === VERDICT_KEY) metrics.verdict = value;
	else if (key === ENVIRONMENTS_KEY) metrics.environments = value.split(ENVIRONMENT_SEPARATOR).filter((environment) => environment !== '');
	else if (IDENTITY_KEYS.includes(key)) metrics[key] = value;
	return true;
}

export function parseMetricsFile(text) {
	const metrics = emptyMetrics();
	for (const line of (text ?? '').split('\n')) {
		const trimmed = line.trim();
		METRICS_LINE_READERS.some((read) => read(metrics, trimmed));
	}
	return { ...metrics, rounds: [...metrics.rounds.values()].sort((left, right) => left.n - right.n) };
}

function timeOf(event) {
	return Date.parse(event.timestamp);
}

function chronological(events) {
	return [...events].sort((left, right) => {
		const [leftTime, rightTime] = [timeOf(left), timeOf(right)];
		if (leftTime < rightTime) return -1;
		return leftTime > rightTime ? 1 : 0;
	});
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

function startOfRound(round) {
	return round === undefined ? Number.POSITIVE_INFINITY : Date.parse(round.start);
}

function roundWindows(rounds, milestones) {
	const started = rounds.filter((round) => Number.isFinite(Date.parse(round.start)));
	return started.map((round, index) => {
		const start = startOfRound(round);
		const phaseEnd = spanAt(start, milestones)?.end ?? Number.POSITIVE_INFINITY;
		return { n: round.n, start, end: Math.min(startOfRound(started[index + 1]), phaseEnd) };
	});
}

function roundNumberAt(time, windows) {
	return windows.find((window) => time >= window.start && time < window.end)?.n ?? null;
}

function agentGroupsOf(runEvents) {
	const groups = new Map();
	for (const event of chronological(runEvents)) {
		if (!hasAgentId(event) || isAuxiliaryQuery(event)) continue;
		const key = agentKeyOf(event);
		groups.set(key, [...(groups.get(key) ?? []), event]);
	}
	return [...groups.values()];
}

function contextSize(event) {
	return numberOrZero(event.input) + numberOrZero(event.cacheRead) + numberOrZero(event.cacheCreation);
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

function launchedAgentOf(events, { agentTypes, milestones, windows }) {
	const [first] = events;
	const { input, output, cacheRead, cacheCreation } = bucketOf(events);
	return {
		events,
		row: {
			role: roleOf(first, agentTypes),
			phase: phaseOf(first, milestones),
			round: roundNumberAt(timeOf(first), windows),
			requests: events.length,
			peakContext: Math.max(...events.map(contextSize)),
			input,
			output,
			cacheRead,
			cacheCreation,
		},
	};
}

function bucketOrNull(events) {
	return events.length === 0 ? null : bucketOf(events);
}

function roundSides(round, agents, windows) {
	const eventsOf = (isPanel) =>
		agents
			.filter((agent) => PANEL_ROLES.has(agent.row.role) === isPanel)
			.flatMap((agent) => agent.events.filter((event) => roundNumberAt(timeOf(event), windows) === round.n));
	return { n: round.n, panel: bucketOrNull(eventsOf(true)), fix: bucketOrNull(eventsOf(false)) };
}

function bucketsByRoleAndPhase(runEvents, { agentTypes, milestones }) {
	const byRole = new Map();
	for (const event of runEvents) {
		const role = roleOf(event, agentTypes);
		byRole.set(role, [...(byRole.get(role) ?? []), event]);
	}
	return Object.fromEntries(
		[...byRole]
			.map(([role, events]) => [role, bucketsBy(events, (event) => phaseOf(event, milestones))])
			.filter(([, phases]) => Object.keys(phases).length > 0),
	);
}

function unmeasuredBlockTokens(reason) {
	return {
		total: null,
		byRole: null,
		byPhase: null,
		byModel: null,
		byRolePhase: null,
		byRound: null,
		agents: null,
		agentsOmitted: null,
		unmeasuredReason: reason,
	};
}

function agentRowsWithinLimit(agents) {
	if (agents.length > AGENT_ROW_LIMIT) return { agents: null, agentsOmitted: { count: agents.length, limit: AGENT_ROW_LIMIT } };
	return { agents: agents.map((agent) => agent.row), agentsOmitted: null };
}

function blockTokens(run, metrics) {
	if (run.unmeasuredReason !== null) return unmeasuredBlockTokens(run.unmeasuredReason);
	const { total, byRole, byPhase, byModel } = summarizeCollectedRun(run);
	const windows = roundWindows(metrics.rounds, run.milestones);
	const agents = agentGroupsOf(run.runEvents).map((events) => launchedAgentOf(events, { ...run, windows }));
	return {
		total,
		byRole,
		byPhase,
		byModel,
		byRolePhase: bucketsByRoleAndPhase(run.runEvents, run),
		byRound: metrics.rounds.map((round) => roundSides(round, agents, windows)),
		...agentRowsWithinLimit(agents),
		unmeasuredReason: null,
	};
}

function nullReasonsOf(block, diffError) {
	const reasons = { [POST_MERGE_REASON_KEY]: POST_MERGE_REASON };
	for (const [key, reason] of Object.entries(NULL_FIELD_REASONS)) {
		if (block[key] === null) reasons[key] = reason;
	}
	for (const phase of PHASES) {
		const { start, end, idleMinutes } = block.phases[phase];
		if (start === null || end === null) reasons[`phases.${phase}`] = NOT_OBSERVED_REASON;
		else if (idleMinutes === null) reasons[`phases.${phase}.idleMinutes`] = IDLE_UNMEASURED_REASON;
	}
	if (block.diff === null) reasons.diff = diffError ?? NOT_MEASURED_REASON;
	return reasons;
}

const RELEASE_TAG_PREFIX = 'v';

function packageVersionAt(root) {
	const file = join(root, RUNTIME_VERSION_FILE);
	if (!existsSync(file)) return '';
	const tag = readFileSync(file, 'utf8').trim();
	return tag.startsWith(RELEASE_TAG_PREFIX) ? tag.slice(RELEASE_TAG_PREFIX.length) : tag;
}

function projectLayerCommitAt(root, planStart) {
	const before = planStart === null || planStart === undefined ? [] : [`--before=${planStart}`];
	const output = execFileSync('git', ['log', '-1', '--format=%h', ...before, '--', ...projectLayerPaths(root)], {
		cwd: root,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	return output.trim();
}

export function harnessVersionAtGit({ planStart, cwd = process.cwd() }) {
	const packageVersion = packageVersionAt(cwd);
	const layerCommit = projectLayerCommitAt(cwd, planStart);
	return packageVersion === '' || layerCommit === '' ? null : `${packageVersion}+${layerCommit}`;
}

export function isHarnessVersion(value) {
	return typeof value === 'string' && value !== '';
}

export function lookedUpHarnessVersion(harnessVersionAt, planStart) {
	try {
		const version = harnessVersionAt(planStart);
		return isHarnessVersion(version) ? version : null;
	} catch {
		return null;
	}
}

function harnessVersionOfMetrics(metrics, harnessVersionAt) {
	if (metrics.harnessVersion !== null) return metrics.harnessVersion;
	if (typeof harnessVersionAt !== 'function') return null;
	return lookedUpHarnessVersion(harnessVersionAt, metrics.phases.plan.start);
}

function ctxUsageOf(sessionLog) {
	const calls = parseJsonLines(sessionLog ?? '').filter((record) => record?.event === CTX_EVENT && Array.isArray(record.options));
	if (calls.length === 0) return null;
	const byOption = {};
	for (const option of calls.flatMap((record) => record.options).filter(isNonEmptyString)) {
		byOption[option] = (byOption[option] ?? 0) + 1;
	}
	return { calls: calls.length, byOption };
}

export function buildRunMetricsBlock({ metricsText, events, sessionLog, approvalsText, diff, diffError, codex, harnessVersionAt }) {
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
		harnessVersion: harnessVersionOfMetrics(metrics, harnessVersionAt),
		resumed: metrics.resumed,
		verdict: metrics.verdict,
		phases: phasesWithIdle(metrics.phases, run),
		counts: metrics.counts,
		rounds: metrics.rounds,
		diff: diff ?? null,
		approvals: summarizeApprovals(approvalsText ?? ''),
		quality: { ...metrics.quality, postMerge: null },
		tokens: blockTokens(run, metrics),
		ctx: ctxUsageOf(sessionLog),
	};
	return { ...block, nullReasons: nullReasonsOf(block, diffError ?? null) };
}

export function renderRunMetricsComment(block) {
	return `<!-- run-metrics ${JSON.stringify(block).replaceAll(COMMENT_CLOSE_CHARACTER, ESCAPED_COMMENT_CLOSE_CHARACTER)} -->`;
}
