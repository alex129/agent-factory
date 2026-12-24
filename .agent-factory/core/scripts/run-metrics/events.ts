import type { JsonRecord } from '../../hooks/lib/json-lines.ts';
import { AGENT_EVENT } from '../../hooks/lib/usage-log.ts';
import { groupsBy } from './buckets.ts';
import type { AgentTypes, RoleModelGroup, UsageEvent } from './types.ts';

export const PHASES = ['plan', 'implement', 'verify', 'review', 'deliver'];
export const MILESTONE_START = 'start';
const ORCHESTRATOR_ROLE = 'orchestrator';
export const AUXILIARY_ROLE = 'auxiliary';
const UNKNOWN_LABEL = 'desconocido';
const MODEL_ALIASES = ['opus', 'sonnet', 'haiku'];
const AUXILIARY_QUERY_SOURCE = 'auxiliary';
const MILESTONE_LINE = /^\S+ (?:start|end) (\S+)$/;
const PHASE_MILESTONE_LINE = new RegExp(`^(${PHASES.join('|')}) (start|end) (\\S+)$`);

function milestoneTime(line: string) {
	const match = MILESTONE_LINE.exec(line.trim());
	const time = match === null ? Number.NaN : Date.parse(match[1] as string);
	return Number.isFinite(time) ? time : null;
}

export function firstMilestoneOf(metricsText: string | null | undefined) {
	const times = (metricsText ?? '')
		.split('\n')
		.map(milestoneTime)
		.filter((time) => time !== null);
	return times.length === 0 ? null : Math.min(...times);
}

export function parseMilestoneLine(line: string) {
	const match = PHASE_MILESTONE_LINE.exec(line.trim());
	const time = match === null ? Number.NaN : Date.parse(match[3] as string);
	if (match === null || !Number.isFinite(time)) return null;
	const [, phase, edge, at] = match as unknown as [string, string, string, string];
	return { phase, edge, at, time };
}

export function timeOf(event: UsageEvent) {
	return Date.parse(event.timestamp);
}

export function chronological(events: UsageEvent[]) {
	return [...events].sort((left, right) => {
		const [leftTime, rightTime] = [timeOf(left), timeOf(right)];
		if (leftTime < rightTime) return -1;
		return leftTime > rightTime ? 1 : 0;
	});
}

function agentKey(session: unknown, agentId: unknown) {
	return JSON.stringify([session, agentId]);
}

export function agentTypesOf(records: JsonRecord[]): AgentTypes {
	return new Map(
		records.filter((record) => record.event === AGENT_EVENT).map((record) => [agentKey(record.session, record.agentId), record.agentType as string]),
	);
}

function hasAgentId(event: UsageEvent) {
	return typeof event.agentId === 'string' && event.agentId !== '';
}

export function isAuxiliaryQuery(event: UsageEvent) {
	return event.querySource === AUXILIARY_QUERY_SOURCE;
}

export function roleOf(event: UsageEvent, agentTypes: AgentTypes) {
	if (isAuxiliaryQuery(event)) return AUXILIARY_ROLE;
	if (!hasAgentId(event)) return ORCHESTRATOR_ROLE;
	return agentTypes.get(agentKey(event.sessionId, event.agentId)) ?? UNKNOWN_LABEL;
}

export function modelOf(event: UsageEvent) {
	return typeof event.model === 'string' && event.model !== '' ? event.model : UNKNOWN_LABEL;
}

export function modelAliasOf(model: string) {
	return MODEL_ALIASES.find((alias) => String(model).includes(alias)) ?? UNKNOWN_LABEL;
}

export function agentsOf(events: UsageEvent[], agentTypes: AgentTypes) {
	const agents = events.filter((event) => hasAgentId(event) && roleOf(event, agentTypes) !== AUXILIARY_ROLE);
	return new Set(agents.map((event) => agentKey(event.sessionId, event.agentId))).size;
}

export function roleModelGroupsOf(runEvents: UsageEvent[], agentTypes: AgentTypes): RoleModelGroup[] {
	const groups = groupsBy(chronological(runEvents), (event) => JSON.stringify([roleOf(event, agentTypes), modelAliasOf(modelOf(event))]));
	return [...groups].map(([key, events]) => {
		const [role, model] = JSON.parse(key) as [string, string];
		return { role, model, events };
	});
}
