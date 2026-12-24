import { buildManifest, checkBindingPlaceholders, writeManifest } from '../scripts/build/index.ts';
import { runChecks } from '../scripts/check/run-checks.ts';
import { loadProjectBinding } from '../scripts/project-binding.ts';
import { createReporter, type Reporter } from './reporter.ts';
import { builtLine } from './summary.ts';

interface Target {
	projectRoot: string;
	reporter?: Reporter;
}

interface Verification {
	ok: boolean;
	lines: string[];
	errors: string[];
}

function generate(projectRoot: string) {
	const unresolved = checkBindingPlaceholders(projectRoot, loadProjectBinding(projectRoot));
	if (unresolved.length > 0) throw new Error(unresolved.join('\n'));
	const manifest = buildManifest(projectRoot);
	writeManifest(projectRoot, manifest);
	return manifest;
}

function verify(projectRoot: string): Verification {
	const errors: string[] = [];
	const lines: string[] = [];
	const ok = runChecks(projectRoot, { log: (line: string) => lines.push(line), error: (line: string) => errors.push(line) });
	return { ok, lines, errors };
}

function reportVerification({ ok, lines, errors }: Verification, reporter: Reporter) {
	for (const line of lines) reporter.log(line);
	if (!ok) throw new Error(errors.join('\n'));
}

export function build({ projectRoot, reporter = createReporter() }: Target) {
	reporter.log(builtLine(generate(projectRoot)));
}

export function check({ projectRoot, reporter = createReporter() }: Target) {
	reportVerification(verify(projectRoot), reporter);
}

export async function buildStep(projectRoot: string, reporter: Reporter) {
	const manifest = await reporter.step('Generating the files', async () => generate(projectRoot), { tag: 'build' });
	reporter.log(builtLine(manifest));
	return manifest;
}

export async function checkStep(projectRoot: string, reporter: Reporter) {
	let result: Verification | undefined;
	try {
		await reporter.step(
			'Checking the installation',
			async () => {
				result = verify(projectRoot);
				if (!result.ok) throw new Error(result.errors.join('\n'));
			},
			{ tag: 'build' },
		);
	} catch (error) {
		if (result === undefined) throw error;
	}
	if (result !== undefined) reportVerification(result, reporter);
}
