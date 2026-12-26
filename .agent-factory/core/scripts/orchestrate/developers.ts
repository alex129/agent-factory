import { RUNS } from '../run-state/record.ts';
import { halt } from './blocks.ts';
import { commitPoint, launchCommits, subject } from './commits.ts';
import { environment, outsideRuns, pathsOverlap } from './environments.ts';
import { has, read, remove, write } from './io.ts';
import { launchMissing, status } from './launches.ts';
import { answerFile, lockFile } from './paths.ts';
import { markedLines, owedItems } from './reports.ts';
import { accept, accepted } from './run-record.ts';
import type { Accepted, Entry, Launch, Run, Slot, SlotResult, Step } from './types.ts';

function upholdDisputes(run: Run, answer: string, env: string) {
	const lock = lockFile(env);
	const upheld = [...answer.matchAll(/^Upheld: (\S+)/gm)].map((match) => match[1]);
	if (upheld.length === 0 || !has(run, lock)) return;
	const kept = read(run, lock)
		.split('\n')
		.filter((line) => line.trim() !== '' && !upheld.includes(line.trim()));
	write(run, lock, kept.map((line) => `${line}\n`).join(''));
}

type Turn = { name: string; report: string; state: string; answer: string; names: string[] };

function pendingIntent(run: Run, slot: Slot, { state, names }: Turn): string | undefined {
	if (state !== 'absent') return undefined;
	const answered = names.map((item) => read(run, answerFile(item))).join('\n');
	return slot.intents.find((path) => has(run, path) && !answered.includes(path));
}

function requireDecision(run: Run, slot: Slot, turn: Turn) {
	const { name, report, state, answer } = turn;
	const intent = pendingIntent(run, slot, turn);
	const deviates = state === 'done' && answer === '' && markedLines(read(run, report), 'Design deviation:').length > 0;
	if (state !== 'blocked' && !intent && !deviates) return;
	halt(run, {
		id: 'decide-developer',
		title: `${name} needs a decision: read ${intent ?? report} and answer in ${answerFile(name)}`,
		fragments: ['decide-developer'],
	});
}

type Pending = { name: string; report: string; first: boolean; names: string[]; reports: string[]; owed: string[] };

function developerLaunch(run: Run, slot: Slot, { name, report, first, names, reports, owed }: Pending): Launch {
	const answers = () => names.map((item) => read(run, answerFile(item)).trim()).filter(Boolean);
	return {
		role: 'developer',
		name,
		report,
		stale: [answerFile(name), ...(first ? slot.intents : [])],
		text: () => slot.text({ report, previous: reports, answers: answers(), owed }),
	};
}

function developer(run: Run, slot: Slot): SlotResult {
	const names: string[] = [];
	const reports: string[] = [];
	let owed: string[] = [];
	for (let turn = 1; ; turn += 1) {
		const suffix = turn === 1 ? '' : `-r${turn}`;
		const name = `${slot.name}${suffix}`;
		const report = `${RUNS}/dev_none_${slot.stem}${suffix}.md`;
		names.push(name);
		reports.push(report);
		const state = status(run, name, report);
		const answer = read(run, answerFile(name));
		if (accepted(run, name)) return { slot, name, reports, fresh: false };
		if (state === 'blocked' && answer !== '') {
			upholdDisputes(run, answer, slot.env);
			continue;
		}
		requireDecision(run, slot, { name, report, state, answer, names });
		if (state !== 'done')
			return { slot, name, reports, launch: developerLaunch(run, slot, { name, report, first: turn === 1, names, reports, owed }) };
		const items = owedItems(read(run, report));
		if (items.length === 0 || owed.length > 0) return { slot, name, reports, fresh: true };
		owed = items;
	}
}

function turnsOf(run: Run, slots: Slot[]): Slot[][] {
	const turns: Slot[][] = [];
	for (const slot of slots) {
		const clashes = (other: Slot) => pathsOverlap(environment(run, slot.env), environment(run, other.env));
		const turn = turns.findLastIndex((others) => others.some(clashes)) + 1;
		turns[turn] = [...(turns[turn] ?? []), slot];
	}
	return turns;
}

function sharedWorktreeLine(run: Run, others: Slot[]): string {
	const named = others.map((other) => `${other.env} (${environment(run, other.env).paths.join(', ')})`).join('; ');
	return `Developers of ${named} work at the same time in this worktree: a file belongs to the environment whose path is the narrowest that contains it; never create or edit a file that belongs to one of those environments; when you need a file of theirs that does not exist yet, finish what does not depend on it and report \`blocked\` naming the file.`;
}

function toldOfOthers(run: Run, slot: Slot, turn: Slot[]): Slot {
	const others = turn.filter((other) => other.env !== slot.env);
	if (others.length === 0) return slot;
	return { ...slot, text: (input) => `${slot.text(input)}\n${sharedWorktreeLine(run, others)}` };
}

function launchTogether(run: Run, step: Step, slots: Slot[]): SlotResult[] {
	const results = slots.map((slot) => developer(run, toldOfOthers(run, slot, slots)));
	const waiting = results.flatMap((result) => result.launch ?? []);
	if (waiting.length > 0) launchMissing(run, step, waiting);
	return results;
}

export function developers(run: Run, step: Step, slots: Slot[], acceptResult: (result: Accepted) => string[]): string[] {
	return turnsOf(run, slots).flatMap((turn) =>
		launchTogether(run, step, turn).flatMap((result, _, together) =>
			acceptResult({ ...result, others: together.filter((other) => other !== result) }),
		),
	);
}

export type Acceptance = { entry: Entry; batch: string; phase: string };

function commitResult(run: Run, result: Accepted, { entry, batch, phase }: Acceptance) {
	const { env, plan, owned = [env] } = result.slot;
	const held = result.others.filter((other) => !accepted(run, other.name)).flatMap((other) => other.slot.owned ?? [other.slot.env]);
	commitPoint(run, { env, envs: owned, held, entry, batch, phase, name: result.name });
	if (plan) remove(run, lockFile(env));
	accept(run, result.name);
}

export function acceptDeveloper(run: Run, result: Accepted, acceptance: Acceptance): string[] {
	const { entry, batch } = acceptance;
	const { env, plan } = result.slot;
	run.reports.push(...result.reports.filter((path) => has(run, path)));
	if (result.fresh) commitResult(run, result, acceptance);
	const batches = plan ? ['red', batch] : [batch];
	const commits = launchCommits(
		run,
		env,
		batches.map((item) => subject(entry, item)),
	);
	if (run.afterApproval)
		run.afterPanel.push(...commits.map((paths) => `- \`${subject(entry, batch)}\` — ${outsideRuns(paths).join(', ')} (review line)`));
	const files = outsideRuns(commits.flat());
	run.files.push(...files);
	return files;
}
