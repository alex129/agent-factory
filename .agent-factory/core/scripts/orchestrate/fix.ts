import type { RoundFinding } from '../review-consolidate/model.ts';
import { RUNS, registeredIds } from '../run-state/record.ts';
import { template } from './blocks.ts';
import { acceptDeveloper, developers } from './developers.ts';
import { environmentOfFile, unique } from './environments.ts';
import { append, designReference, digested, gitOut, metrics, read } from './io.ts';
import { digestOf } from './paths.ts';
import { lastEntry, planEnvs, requiredPlan } from './plan.ts';
import { accept, accepted, ops } from './run-record.ts';
import { list, owedList, pointers } from './text.ts';
import type { Run, Slot, SlotText } from './types.ts';
import { environmentsTouched, verificationEnvironments, verifyWithRetry } from './verification.ts';

export type Fix = { label: string; batch: string; source: string; listPath: string; findings: RoundFinding[] };

type FixList = { env: string; several: boolean; items: RoundFinding[] };

export function fixListIds(run: Run, path: string): string[] {
	return unique([...read(run, path).matchAll(/^\s*-\s*(F\d+)\b/gm)].map((match) => match[1]));
}

export function accountedIds(run: Run, path: string): string[] {
	const registered = registeredIds(metrics(run));
	const out = [...read(run, path).matchAll(/^[ \t]*Out:[ \t]*(F\d+)[ \t]+(?:([fq]\d+)\b|issue[ \t]+\S+)/gm)]
		.filter(([, , entry]) => entry === undefined || registered.includes(entry))
		.map((match) => match[1]);
	return [...fixListIds(run, path), ...out];
}

function snapshotOf(run: Run, path: string): string {
	const recorded = read(run, path).match(/^Snapshot: (\S+)/m)?.[1];
	if (recorded) return recorded;
	const snapshot = gitOut(run, 'stash', 'create') || gitOut(run, 'rev-parse', 'HEAD');
	append(run, path, `\nSnapshot: ${snapshot}\n`);
	return snapshot;
}

type Text = { env: string; items: RoundFinding[]; fix: Fix; intent: string; high: boolean };

function fixText(run: Run, { env, items, fix, intent, high }: Text, { report, answers, owed }: SlotText): string {
	const captures = items.filter((item) => item.category === 'Design').map((item) => item.file);
	return [
		template(run, 'fix', { report, digest: digestOf(run.change, env) }).trimEnd(),
		`Environment: ${env}`,
		`Task: ${requiredPlan(run)
			.entries.map((entry) => entry.id)
			.join(', ')}; none — the fix list below`,
		...(items.length > 0 ? [`Findings: ${fix.source}`] : []),
		...list(
			'Fix list',
			items.map((item) => `${item.id} ${item.severity}${item.repro ? ` — repro: ${item.repro}` : ''}`),
		),
		`Fix list notes: ${fix.listPath}`,
		`risk: ${high ? `high; intent path ${intent}` : 'normal'}`,
		...(captures.length > 0 && designReference(run, env) ? ['UI batch', ...list('Captures', captures)] : []),
		...owedList(owed),
		...list('Decisions of the orchestrator', answers),
		...pointers(planEnvs(run, env)),
	].join('\n');
}

function fixSlot(run: Run, fix: Fix, { env, several, items }: FixList): Slot {
	const suffix = several ? `_${env}` : '';
	const name = `${fix.label}${suffix}`;
	const high = /risk: high/.test(read(run, fix.listPath));
	const intent = `${RUNS}/intent_none_${name}.md`;
	return {
		name,
		stem: name,
		env,
		intents: high ? [intent] : [],
		text: (input) => fixText(run, { env, items, fix, intent, high }, input),
	};
}

function environmentOfItem(run: Run, item: RoundFinding, planned: string[]): string {
	const design = item.sources
		?.find((source) => source.startsWith('design_'))
		?.slice(7)
		.replace(/-g\d+$/, '');
	return digested(run, [environmentOfFile(run, item.file), design])[0] ?? planned[0];
}

function fixSlots(run: Run, fix: Fix): Slot[] {
	const ids = fixListIds(run, fix.listPath);
	const items = fix.findings.filter((finding) => ids.includes(finding.id));
	const planned = environmentsTouched(
		run,
		items.map((item) => item.file),
	);
	const envOfItem = (item: RoundFinding) => environmentOfItem(run, item, planned);
	const envs = items.length > 0 ? unique(items.map(envOfItem)) : planned;
	return envs.map((env) => fixSlot(run, fix, { env, several: envs.length > 1, items: items.filter((item) => envOfItem(item) === env) }));
}

export function fixRound(run: Run, fix: Fix): { files: string[]; snapshot: string } {
	const { label, batch, listPath } = fix;
	snapshotOf(run, listPath);
	if (!accepted(run, `${label}_started`)) {
		ops(run, 'fixRounds+1');
		accept(run, `${label}_started`);
	}
	const files = developers(run, { id: 'fix', title: `fix round ${label}` }, fixSlots(run, fix), (result) =>
		acceptDeveloper(run, result, { entry: lastEntry(run), batch, phase: 'fix' }),
	);
	verifyWithRetry(run, verificationEnvironments(run, files), label);
	return { files, snapshot: snapshotOf(run, listPath) };
}
