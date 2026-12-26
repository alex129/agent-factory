import { posix } from 'node:path';
import { matchTemplate, singleSimpleCommand } from '../../hooks/lib/command-template.ts';
import { soleCheckOwner } from '../../hooks/lib/unit-dir.ts';
import { HARNESS_ENVIRONMENT_ID } from '../project-binding.ts';
import { RUNS } from '../run-state/record.ts';
import { worktreeTree } from '../run-state/tree.ts';
import { metrics, read, write } from './io.ts';
import { envOfTest, listedTests, testedUnits, unitOf } from './listed-tests.ts';
import { accept, accepted } from './run-record.ts';
import type { Run } from './types.ts';

function gateCommandsRun(run: Run): string[] {
	const lines = new RegExp(`^verify gate (?:PASS|FAIL) ${worktreeTree(run.cwd)} (.+)$`, 'gm');
	return [...metrics(run).matchAll(lines)].map((match) => match[1]);
}

function isCovered(run: Run, file: string, commands: string[], harnessTestReplaces: boolean): boolean {
	const env = envOfTest(run, file) as string;
	const unit = unitOf(run, env);
	if (unit === undefined) return false;
	if (unit.run !== undefined && commands.includes(unit.run)) return true;
	if (env === HARNESS_ENVIRONMENT_ID && harnessTestReplaces && commands.includes(run.binding.tests.verification.harness_test)) return true;
	return commands.some((command) => {
		const owner = soleCheckOwner(command, testedUnits(run));
		if (owner !== undefined && owner.id !== env && (owner.unit.dir ?? unit.dir) !== undefined) return false;
		const argv = singleSimpleCommand(command);
		const files = argv && matchTemplate(unit.run_file, argv)?.files;
		return files?.some((given) => posix.join(unit.dir ?? '', given) === file) === true;
	});
}

export const isChecked = (run: Run, number: number) => accepted(run, `tests_run${number}_ok`) || accepted(run, `tests_run${number}_missing`);

export function uncoveredTests(run: Run, number: number, harnessTestReplaces: boolean): string[] {
	const mark = `tests_run${number}`;
	const record = `${RUNS}/${mark}.md`;
	if (accepted(run, `${mark}_ok`)) return [];
	if (accepted(run, `${mark}_missing`)) return read(run, record).split('\n').filter(Boolean);
	const listed = listedTests(run);
	const commands = listed.length === 0 ? [] : gateCommandsRun(run);
	const missing = listed.filter((file) => !isCovered(run, file, commands, harnessTestReplaces));
	if (missing.length > 0) write(run, record, `${missing.join('\n')}\n`);
	accept(run, `${mark}_${missing.length > 0 ? 'missing' : 'ok'}`);
	return missing;
}
