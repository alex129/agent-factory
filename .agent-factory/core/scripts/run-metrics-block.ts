import { bucketOf, bucketsBy, contextSize } from './run-metrics/buckets.ts';
import { collectRunEvents, summarizeCollectedRun } from './run-metrics/collect.ts';
import { agentsOf, chronological, isAuxiliaryQuery, modelAliasOf, modelOf, PHASES, roleModelGroupsOf, timeOf } from './run-metrics/events.ts';
import { MINUTE_MS, roundToOneDecimal } from './run-metrics/format.ts';
import { lspTotalsOf } from './run-metrics/lsp.ts';
import { parseMetricsFile } from './run-metrics/metrics-file.ts';
import type {
	AgentTypes,
	BlockInputs,
	CollectedRun,
	DiffCounts,
	RoleModelGroup,
	RunMetricsBlock,
	Span,
	TokenSummary,
	UsageEvent,
} from './run-metrics/types.ts';

export { parseMetricsFile, registeredEntries } from './run-metrics/metrics-file.ts';

const SCHEMA_VERSION = 5;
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
} as const;

interface AgentContextQuery {
	events: unknown[] | null;
	agentId: string;
	threshold: number;
}

interface BlockSources extends BlockInputs {
	diff: DiffCounts | null;
	diffError: string | null;
}

function unmeasuredAgentContext(agentId: string, threshold: number, reason: string) {
	return { agentId, requests: 0, lastContext: null, peakContext: null, threshold, overThreshold: null, reason };
}

export function agentContextUsage({ events, agentId, threshold }: AgentContextQuery) {
	if (events === null) return unmeasuredAgentContext(agentId, threshold, UNREADABLE_EVENTS_LOG_REASON);
	const ofAgent = (events as (UsageEvent | null)[]).filter((event): event is UsageEvent => event?.agentId === agentId && !isAuxiliaryQuery(event));
	const requests = chronological(ofAgent);
	const last = requests.at(-1);
	if (last === undefined) return unmeasuredAgentContext(agentId, threshold, NO_AGENT_REQUEST_REASON);
	const lastContext = contextSize(last);
	return {
		agentId,
		requests: requests.length,
		lastContext,
		peakContext: Math.max(...requests.map(contextSize)),
		threshold,
		overThreshold: lastContext > threshold,
	};
}

function idleMinutesOf(span: Span, runEvents: UsageEvent[]) {
	const start = Date.parse(span.start ?? '');
	const end = Date.parse(span.end ?? '');
	if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
	const times = runEvents
		.map(timeOf)
		.filter((time) => time >= start && time < end)
		.sort((left, right) => left - right);
	const edges = [start, ...times, end];
	const idle = edges.slice(1).reduce((sum, time, index) => {
		const gap = time - (edges[index] as number);
		return gap > IDLE_GAP_MS ? sum + gap : sum;
	}, 0);
	return roundToOneDecimal(idle / MINUTE_MS);
}

function phasesWithIdle(phases: Record<string, Span>, run: CollectedRun) {
	return Object.fromEntries(
		PHASES.map((phase) => {
			const span = phases[phase] as Span;
			return [phase, { ...span, idleMinutes: run.unmeasuredReason === null ? idleMinutesOf(span, run.runEvents) : null }];
		}),
	);
}

function roleModelRowOf({ role, model, events }: RoleModelGroup, agentTypes: AgentTypes) {
	return {
		role,
		model,
		requests: events.length,
		agents: agentsOf(events, agentTypes),
		peakContext: Math.max(...events.map(contextSize)),
		...bucketOf(events),
	};
}

function blockTokens(run: CollectedRun): TokenSummary {
	const summary = summarizeCollectedRun(run);
	if (run.unmeasuredReason !== null) return { ...summary, byRoleModel: null };
	return {
		...summary,
		byModel: bucketsBy(run.runEvents, (event) => modelAliasOf(modelOf(event))),
		byRoleModel: roleModelGroupsOf(run.runEvents, run.agentTypes).map((group) => roleModelRowOf(group, run.agentTypes)),
	};
}

function nullReasonsOf(block: Omit<RunMetricsBlock, 'nullReasons'>, diffError: string | null) {
	const reasons: Record<string, string> = {};
	for (const [key, reason] of Object.entries(NULL_FIELD_REASONS)) {
		if (block[key as keyof typeof NULL_FIELD_REASONS] === null) reasons[key] = reason;
	}
	for (const phase of PHASES) {
		const { start, end } = block.phases[phase] as Span;
		if (start === null || end === null) reasons[`phases.${phase}`] = NOT_OBSERVED_REASON;
	}
	if (block.diff === null) reasons.diff = diffError ?? NOT_MEASURED_REASON;
	return reasons;
}

export function buildRunMetricsBlock({ metricsText, events, sessionLog, refsLog, diff, diffError, codex }: BlockSources): RunMetricsBlock {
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
		...(typeof refsLog === 'string' ? { lsp: lspTotalsOf(refsLog) } : {}),
	};
	return { ...block, nullReasons: nullReasonsOf(block, diffError ?? null) };
}

export function renderRunMetricsComment(block: object) {
	return `<!-- run-metrics ${JSON.stringify(block).replaceAll(COMMENT_CLOSE_CHARACTER, ESCAPED_COMMENT_CLOSE_CHARACTER)} -->`;
}
