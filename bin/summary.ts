const FORGE_NAMES: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab' };

export function summarizeChanges(changes: string[]) {
	const count = (verb: string) => changes.filter((change) => change.startsWith(`${verb} `)).length;
	return { total: changes.length, renamed: count('renamed'), removed: count('removed'), added: count('added'), updated: count('updated') };
}

export function plural(count: number, noun: string) {
	return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function formatDuration(ms: number) {
	return `${(ms / 1000).toFixed(1)}s`;
}

export function builtLine(manifest: { files: unknown[] }) {
	return `agent-factory build -> ${manifest.files.length} files written`;
}

export function closingDetails(manifest: { files: unknown[] }, started: number, now: number) {
	return [`${plural(manifest.files.length, 'file')} written in ${formatDuration(now - started)}`];
}

export function detectedLine({ binding }: { binding: Record<string, Record<string, unknown>> }) {
	const forge = String(binding.ci?.forge ?? '');
	const values = [binding.toolchain?.package_manager, FORGE_NAMES[forge] ?? forge, binding.ci?.base_branch];
	return values.filter((value) => value !== undefined && value !== '').join(' · ');
}

export function updateNextStep(changes: string[]) {
	const toDecide = changes.filter((change) => change.includes(' — to decide: ')).length;
	return toDecide === 0
		? 'Next: open Claude and run /setup, then commit harness/, .agent-factory/ and the generated files'
		: `Next: decide the ${plural(toDecide, 'change')} marked «to decide» in harness/project.yaml, run /setup, then commit`;
}
