import { parseJsonLines } from '../../hooks/lib/json-lines.ts';
import { SESSION_EVENT } from '../../hooks/lib/usage-log.ts';
import { bucketOf, bucketsBy, groupsBy } from './buckets.ts';
import { agentsOf, agentTypesOf, firstMilestoneOf, modelOf, roleOf } from './events.ts';
import type { AgentTypes, BlockInputs, Buckets, CollectedRun, TokenSummary, UsageEvent } from './types.ts';

const NOT_MEASURED_CODEX = 'Codex';
const NOT_MEASURED_NO_RECEIVER = 'receptor no disponible';
const NOT_MEASURED_NO_SESSIONS = 'sin sesiones';
export const NOT_MEASURED_TELEMETRY_OFF = 'telemetría no activada';

function unmeasuredTokens(reason: string): TokenSummary {
	return { total: null, byRole: null, byModel: null, unmeasuredReason: reason };
}

function isBeforeFirstMilestone(event: UsageEvent, firstMilestone: number | null) {
	return firstMilestone !== null && Date.parse(event.timestamp) < firstMilestone;
}

function eventsOfSessions(events: unknown[], sessions: Set<unknown>, firstMilestone: number | null) {
	return (events as (UsageEvent | null)[]).filter(
		(event): event is UsageEvent =>
			event !== null && typeof event === 'object' && sessions.has(event.sessionId) && !isBeforeFirstMilestone(event, firstMilestone),
	);
}

export function collectRunEvents({ events, sessionLog, metricsText, codex }: BlockInputs): CollectedRun {
	if (codex === true) return { unmeasuredReason: NOT_MEASURED_CODEX };
	if (!Array.isArray(events)) return { unmeasuredReason: NOT_MEASURED_NO_RECEIVER };
	const records = parseJsonLines(sessionLog ?? '');
	const sessions = new Set(records.filter((record) => record.event === SESSION_EVENT).map((record) => record.session));
	if (sessions.size === 0) return { unmeasuredReason: NOT_MEASURED_NO_SESSIONS };
	const runEvents = eventsOfSessions(events, sessions, firstMilestoneOf(metricsText));
	if (runEvents.length === 0) return { unmeasuredReason: NOT_MEASURED_TELEMETRY_OFF };
	return { unmeasuredReason: null, runEvents, agentTypes: agentTypesOf(records) };
}

function roleBucketsOf(events: UsageEvent[], agentTypes: AgentTypes): Buckets {
	return Object.fromEntries(
		[...groupsBy(events, (event) => roleOf(event, agentTypes))].map(([role, group]) => [
			role,
			{ ...bucketOf(group), agents: agentsOf(group, agentTypes) },
		]),
	);
}

export function summarizeCollectedRun(run: CollectedRun): TokenSummary {
	if (run.unmeasuredReason !== null) return unmeasuredTokens(run.unmeasuredReason);
	return {
		total: bucketOf(run.runEvents),
		byRole: roleBucketsOf(run.runEvents, run.agentTypes),
		byModel: bucketsBy(run.runEvents, modelOf),
		unmeasuredReason: null,
	};
}

export function summarizeTokens(input: BlockInputs) {
	return summarizeCollectedRun(collectRunEvents(input));
}
