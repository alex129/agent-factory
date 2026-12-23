import { cpSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { PROJECT_BINDING_FILE } from '../scripts/project-binding.mjs';
import { cleanupOldHarness } from './harness-cleanup.ts';
import { applyInitAnswers, askInitAnswers, createPrompter, type Prompter } from './init-answers.ts';
import { defaultInitAnswers, type InitAnswers } from './init-values.ts';
import { PACKAGE_DIR } from './package-info.ts';
import { detectProject } from './project-detection.ts';
import type { Detected } from './project-values.ts';
import { buildStep } from './generate.ts';
import { createReporter, type Reporter } from './reporter.ts';
import { keepPreviousFiles, moveHarnessToPrevious, reportMoves, reportRemovedHooks, reportSetAside, setAsideCoreCollisions } from './set-aside.ts';
import { closingDetails, detectedLine } from './summary.ts';
import { type Installation, update } from './update.ts';

const TEMPLATE_DIR = path.join('templates', 'project', 'harness');
const SETUP_HINT = 'agent-factory init -> open Claude and run /setup';

function writeTemplate(source: string, projectRoot: string) {
	cpSync(path.join(source, TEMPLATE_DIR), path.join(projectRoot, 'harness'), {
		recursive: true,
	});
}

async function askBasics({ projectRoot, reporter, prompter }: { projectRoot: string; reporter: Reporter; prompter: Prompter | undefined }) {
	const detected = detectProject(projectRoot);
	let answers: InitAnswers = defaultInitAnswers();
	if (reporter.interactive && prompter !== undefined) {
		reporter.log(detectedLine(detected), { tag: 'detect' });
		answers = await askInitAnswers({ detected, prompter, projectRoot });
	}
	return { detected, answers };
}

interface Answered {
	projectRoot: string;
	reporter: Reporter;
	detected: Detected;
	answers: InitAnswers;
}

async function writeAnswers({ projectRoot, reporter, detected, answers }: Answered) {
	try {
		await reporter.step('Writing the answers', async () => applyInitAnswers(projectRoot, detected, answers), { tag: 'write' });
	} catch (error) {
		for (const file of ['project.yaml', 'instructions.md']) rmSync(path.join(projectRoot, 'harness', file), { force: true });
		throw error;
	}
}

async function retirePreviousHarness(projectRoot: string, reporter: Reporter, setAside: string[]) {
	if (!existsSync(path.join(projectRoot, PROJECT_BINDING_FILE))) return;
	const moved = await reporter.step('Setting aside the previous harness', async () => moveHarnessToPrevious(projectRoot), { tag: 'write' });
	reportMoves(reporter, moved, setAside);
	const cleanup = await reporter.step('Cleaning up the old harness', async () => cleanupOldHarness({ projectRoot }), { tag: 'write' });
	for (const line of [...cleanup.done, ...cleanup.toDecide]) reporter.log(line);
}

export async function init({
	projectRoot,
	from,
	version,
	reporter = createReporter(),
	prompter = process.stdin.isTTY ? createPrompter() : undefined,
}: Installation & { prompter?: Prompter | undefined }) {
	const started = Date.now();
	const source = from === undefined ? PACKAGE_DIR : path.resolve(from);
	const setAside: string[] = [];
	const basics = await askBasics({ projectRoot, reporter, prompter });
	await retirePreviousHarness(projectRoot, reporter, setAside);
	await update({ projectRoot, from, version, reporter });
	const kept = await reporter.step('Setting aside the previous files', async () => keepPreviousFiles(projectRoot), { tag: 'write' });
	reportMoves(reporter, kept, setAside);
	await reporter.step('Writing the template', async () => writeTemplate(source, projectRoot), { tag: 'write' });
	await writeAnswers({ projectRoot, reporter, ...basics });
	const collisions = await reporter.step('Setting aside the files named like the core', async () => setAsideCoreCollisions(projectRoot), {
		tag: 'write',
	});
	reportMoves(reporter, collisions.moves, setAside);
	if (reporter.interactive) reportSetAside(reporter, setAside);
	reportRemovedHooks(reporter, collisions.removed);
	const manifest = await buildStep(projectRoot, reporter);
	const details = closingDetails(manifest, started, Date.now());
	reporter.outro(reporter.interactive ? 'Next: open Claude and run /setup' : SETUP_HINT, details);
}
