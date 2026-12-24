import { testKinds } from '../project-binding.ts';
import { RUNS } from '../run-state/record.ts';
import { template } from './blocks.ts';
import { acceptDeveloper, developers } from './developers.ts';
import { environment } from './environments.ts';
import { designReference, has, read } from './io.ts';
import { attempts } from './launches.ts';
import { digestOf, ENGINE, lockFile } from './paths.ts';
import { requiredPlan } from './plan.ts';
import { once, register } from './run-record.ts';
import { list, owedList, pointers } from './text.ts';
import type { Entry, EnvPlan, Run, Slot, SlotText, Step } from './types.ts';

type Cycle = { run: Run; entry: Entry; env: EnvPlan; issue: string; suffix: string };

const intentPath = ({ issue, suffix }: Cycle, index: number) => `${RUNS}/intent_none${issue}_batch${index + 1}${suffix}.md`;

function greenBatches(cycle: Cycle): string[] {
	return (cycle.env.green ?? []).map((batch, index) => {
		const intent = batch.risk === 'high' ? `; intent path ${intentPath(cycle, index)}` : '';
		return `step ${index + 1} (risk: ${batch.risk}${intent}): ${batch.tasks.join(' · ')}`;
	});
}

function redTasks(env: EnvPlan): string[] {
	if (env.exempt) return [];
	return env.red?.length ? env.red : ['no red task named'];
}

function closeTasks(env: EnvPlan, needsClose: boolean): string[] {
	if (!needsClose) return [];
	return env.close?.length ? env.close : ['no close task named'];
}

function needsClose({ run, env }: Cycle): boolean {
	return (env.close ?? []).length > 0 || testKinds(run.binding).some((kind) => kind.environment === env.env);
}

function startOf({ run, env }: Cycle, { previous, owed }: SlotText) {
	const done = previous.flatMap((path) => [...read(run, path).matchAll(/^- (?:green )?step (\d+)\b/gim)].map((match) => Number(match[1])));
	const step = Math.max(0, ...done) + 1;
	const redDone = has(run, lockFile(env.env));
	let start = 'contract';
	if (env.exempt || redDone) start = step > (env.green ?? []).length ? 'close' : `green step ${step}`;
	if (owed.length > 0) start = 'close';
	return { start, redDone };
}

function cycleText(cycle: Cycle, input: SlotText): string {
	const { run, entry, env } = cycle;
	const { report, previous, answers, owed } = input;
	const { start, redDone } = startOf(cycle, input);
	const closing = needsClose(cycle);
	if (!closing && owed.length === 0) register(run, 'decision', `Close skipped in ${env.env}: nothing to close`);
	const ui = (env.ui || environment(run, env.env)?.ui) && designReference(run, env.env);
	return [
		template(run, 'cycle', { report, digest: digestOf(run.change, env.env), start }).trimEnd(),
		`Task: ${entry.id} — ${entry.title ?? entry.summary}; none — issue ${entry.id}, the tasks come from the issue description`,
		`Environment: ${env.env}`,
		env.exempt ? 'Exempt entry: no contract, no red tests, no `red` op.' : `Red op: ${ENGINE} red ${env.env} --contract <file>… --red <file>…`,
		...list('Red tasks', redTasks(env)),
		...list('Green batches, in order', greenBatches(cycle)),
		...list('Close tasks', closeTasks(env, closing)),
		...(ui ? ['UI batch'] : []),
		...list('Handover reports', redDone || answers.length + owed.length > 0 ? previous.filter((path) => has(run, path)) : []),
		...owedList(owed),
		...list('Reports of earlier entries (read their ### New symbols rows)', run.reports),
		...list('Decisions of the orchestrator', answers),
		...pointers([env]),
	].join('\n');
}

function cycleSlot(run: Run, entry: Entry, env: EnvPlan): Slot {
	const issue = requiredPlan(run).entries.length > 1 ? `_${entry.id}` : '';
	const suffix = entry.envs.length > 1 ? `_${env.env}` : '';
	const cycle = { run, entry, env, issue, suffix };
	const intents = (env.green ?? []).flatMap((batch, index) => (batch.risk === 'high' ? [intentPath(cycle, index)] : []));
	const stem = `${issue ? `${entry.id}_` : ''}cycle${suffix}`;
	const text = (input: SlotText) => cycleText(cycle, input);
	return { name: `cycle${issue}${suffix}`, stem, env: env.env, intents, text, entry, plan: env };
}

function implementEntry(run: Run, entry: Entry, index: number) {
	const slots = entry.envs.map((env) => cycleSlot(run, entry, env));
	const starting = slots.every((slot) => attempts(run, slot.name) === 0);
	if (index === 0 && starting) {
		once(run, /^plan end /m, 'plan:end');
		once(run, /^implement start /m, 'implement:start');
	}
	const step: Step = {
		id: 'implement',
		title: `cycle of ${entry.id} (${entry.envs.map((env) => env.env).join(', ')})`,
		fragments: requiredPlan(run).entries.length > 1 && starting ? ['epic'] : [],
	};
	developers(run, step, slots, (result) => {
		const batch = result.slot.plan?.exempt === true ? 'contract' : 'green';
		return acceptDeveloper(run, result, { entry, batch, phase: batch });
	});
}

export function implement(run: Run) {
	for (const [index, entry] of requiredPlan(run).entries.entries()) implementEntry(run, entry, index);
	once(run, /^implement end /m, 'implement:end', 'verify:start');
}
