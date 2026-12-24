import { RUNS } from '../run-state/record.ts';
import { Refusal } from '../run-state/refusal.ts';
import { block } from './blocks.ts';
import { unstackBranch } from './delivery.ts';
import { has } from './io.ts';
import { recordFailure } from './launches.ts';
import { panelRound } from './panel.ts';
import { ENGINE, PLAN } from './paths.ts';
import { readPlan } from './plan.ts';
import { commitRed, redArguments } from './red.ts';
import { Halt, Stop } from './signals.ts';
import type { CommandContext } from './types.ts';
import { describeVerdict } from './verdicts.ts';
import { createRun, walk } from './walk.ts';

type Command = (args: string[], context: CommandContext) => string;

function options(args: string[], allowed: Record<string, 'value' | 'flag'>): Record<string, string | true> {
	const values: Record<string, string | true> = {};
	for (let index = 0; index < args.length; index += 1) {
		const name = args[index];
		if (!Object.hasOwn(allowed, name)) throw new Refusal(`unknown argument "${name}"`);
		if (allowed[name] === 'flag') values[name.slice(2)] = true;
		else {
			if (args[index + 1] === undefined) throw new Refusal(`${name} needs a value`);
			values[name.slice(2)] = args[index + 1];
			index += 1;
		}
	}
	return values;
}

export const next: Command = (args, context) => {
	const values = options(args, { '--modes': 'value', '--no-pr': 'flag' });
	if (values.modes === undefined) throw new Refusal('next needs --modes <dir>');
	const run = createRun(context, { modes: values.modes as string, noPr: values['no-pr'] === true });
	try {
		return walk(run);
	} catch (error) {
		if (error instanceof Halt) return error.block;
		if (error instanceof Stop) return block(run, { id: 'stopped', title: error.reason, fragments: ['summary'] });
		throw error;
	}
};

type PanelOptions = { change: string; round: number; base: string; head?: string; modes: string };

function panelOptions(args: string[]): PanelOptions {
	const values = options(args, { '--change': 'value', '--round': 'value', '--base': 'value', '--head': 'value', '--modes': 'value' });
	const { change, round, base, head, modes } = values as Record<string, string | undefined>;
	if (!change || !/^[1-9]\d*$/.test(round ?? '') || !base || !modes)
		throw new Refusal('panel needs --change <c> --round <N> --base <sha> --modes <dir>');
	return { change, round: Number(round), base, head, modes };
}

export const panel: Command = (args, context) => {
	const { change, round, base, head, modes } = panelOptions(args);
	const run = createRun(context, { modes, change });
	run.head = head;
	run.follow = `Then: ${ENGINE} panel --change ${change} --round ${round} --base ${base}${head ? ` --head ${head}` : ''} --modes ${modes}`;
	if (change !== 'none') run.recordFile = `${RUNS}/review_${change}_r${round}_launches.md`;
	else if (has(run, PLAN)) run.plan = readPlan(run);
	try {
		panelRound(run, change, round, base);
		return block(run, { id: 'verdict', title: `round ${round} is consolidated`, notes: describeVerdict(run, change, round), last: true });
	} catch (error) {
		if (error instanceof Halt) return error.block;
		if (!(error instanceof Stop)) throw error;
		recordFailure(run, error);
		return block(run, { id: 'stopped', title: error.reason, last: true });
	}
};

export const red: Command = (args, context) => {
	const parsed = redArguments(args);
	return commitRed(createRun(context, { modes: '' }), parsed);
};

export const unstack: Command = (args, context) => {
	const values = options(args, { '--blocker': 'value', '--merged': 'value', '--modes': 'value' });
	const { blocker, merged, modes } = values as Record<string, string | undefined>;
	if (!blocker || !merged || !modes) throw new Refusal('unstack needs --blocker <sha> --merged <sha> --modes <dir>');
	const run = createRun(context, { modes });
	run.follow = `Then: ${ENGINE} unstack --blocker ${blocker} --merged ${merged} --modes ${modes}`;
	try {
		const base = unstackBranch(run, blocker, merged);
		return block(run, { id: 'unstacked', title: `the branch holds only its own changes over ${base}`, last: true });
	} catch (error) {
		if (error instanceof Halt) return error.block;
		throw error;
	}
};

const COMMANDS: Record<string, Command> = { next, red, panel, unstack };

export function main(argv: string[], context: CommandContext) {
	const [command, ...args] = argv;
	try {
		if (!Object.hasOwn(COMMANDS, command ?? '')) throw new Refusal(`unknown command "${command ?? ''}": next, red, panel or unstack`);
		return { code: 0, stdout: `${COMMANDS[command](args, context)}\n`, stderr: '' };
	} catch (error) {
		return { code: 1, stdout: '', stderr: `orchestrate: ${(error as Error).message}\n` };
	}
}
