import { buildStep, checkStep } from './generate.ts';
import type { Reporter } from './reporter.ts';
import { reportMoves, reportRemovedHooks, reportSetAside, setAsideCoreCollisions } from './set-aside.ts';
import { closingDetails, updateNextStep } from './summary.ts';
import { type Installation, update } from './update.ts';

const SETUP_HINT = 'agent-factory update -> open Claude and run /setup';

export async function runUpdate(installation: Installation & { reporter: Reporter }) {
	const { projectRoot, reporter } = installation;
	const started = Date.now();
	const changes = await update(installation);
	const setAside: string[] = [];
	const collisions = await reporter.step('Setting aside the files named like the core', async () => setAsideCoreCollisions(projectRoot), {
		tag: 'write',
	});
	reportMoves(reporter, collisions.moves, setAside);
	if (reporter.interactive) reportSetAside(reporter, setAside);
	reportRemovedHooks(reporter, collisions.removed);
	const manifest = await buildStep(projectRoot, reporter);
	await checkStep(projectRoot, reporter);
	reporter.outro(reporter.interactive ? updateNextStep(changes) : SETUP_HINT, closingDetails(manifest, started, Date.now()));
}
