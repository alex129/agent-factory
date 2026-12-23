import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { INSTALLED_CORE_DIR, writeCoreManifest } from '../scripts/build.mjs';
import { migrateProjectBinding, migrateRenamedSlots } from '../scripts/project-binding.mjs';
import { resolveVersion } from './arguments.ts';
import { writeCore, writeScripts } from './core-copy.ts';
import { PACKAGE_DIR, packageVersion } from './package-info.ts';
import { detectLintConfig } from './project-detection.ts';
import { createReporter, type Reporter } from './reporter.ts';
import { plural, summarizeChanges } from './summary.ts';

const BINDING_FILE = path.join('harness', 'project.yaml');
const BIN_DIR = '.agent-factory/bin';
const VERSION_FILE = '.agent-factory/version';
const DEFAULTS_FILE = 'defaults.yaml';

export interface Installation {
	projectRoot: string;
	from?: string | undefined;
	version?: string | undefined;
	reporter?: Reporter;
}

async function migrateBinding(source: string, projectRoot: string, reporter: Reporter) {
	const changes: string[] = await reporter.step(
		'Migrating configuration',
		async () =>
			existsSync(path.join(projectRoot, BINDING_FILE))
				? migrateProjectBinding(projectRoot, path.join(source, DEFAULTS_FILE), detectLintConfig(projectRoot))
				: [],
		{ tag: 'migrate' },
	);
	if (!reporter.interactive) {
		for (const change of changes) reporter.warn(`${BINDING_FILE}: ${change}`);
		return changes;
	}
	if (changes.length === 0) return changes;
	const { total, renamed, removed, added, updated } = summarizeChanges(changes);
	reporter.summary(`${total} changes · ${renamed} renamed · ${removed} removed · ${added} added · ${updated} updated`, changes, { tag: 'migrate' });
	return changes;
}

function moveSlots(projectRoot: string, reporter: Reporter) {
	const slotMoves: string[] = migrateRenamedSlots(projectRoot);
	if (!reporter.interactive) for (const line of slotMoves) reporter.warn(line);
	else if (slotMoves.length > 0) reporter.summary(`${plural(slotMoves.length, 'slot file')} moved`, slotMoves, { tag: 'migrate' });
	return slotMoves;
}

export async function update({ projectRoot, from, version, reporter = createReporter() }: Installation) {
	const source = from === undefined ? PACKAGE_DIR : path.resolve(from);
	await reporter.step('Downloading the core', async () => writeCore(source, projectRoot), { tag: 'core' });
	const bundleWarnings = await reporter.step(
		'Preparing the scripts',
		async () =>
			writeScripts({
				source,
				binDir: path.join(projectRoot, BIN_DIR),
				usePrebuilt: from === undefined,
				logLevel: reporter.interactive ? 'silent' : 'warning',
			}),
		{ tag: 'scripts' },
	);
	if (reporter.interactive) for (const warning of bundleWarnings) reporter.warn(warning.trimEnd());
	const resolvedVersion = await reporter.step(
		'Writing the manifest and version',
		async () => {
			writeCoreManifest(projectRoot);
			const resolved = resolveVersion(from, version, packageVersion);
			writeFileSync(path.join(projectRoot, VERSION_FILE), `${resolved}\n`);
			return resolved;
		},
		{ tag: 'core' },
	);
	reporter.log(`agent-factory update -> ${INSTALLED_CORE_DIR} at ${resolvedVersion}`);
	const bindingChanges = await migrateBinding(source, projectRoot, reporter);
	return [...bindingChanges, ...moveSlots(projectRoot, reporter)];
}
