const OUTSIDE_CHANGES = ['tasks/', '.agent-runs/'];

export const WITHOUT_OUTSIDE_CHANGES = ['--', '.', ...OUTSIDE_CHANGES.map((prefix) => `:(exclude)${prefix}`)];

export function changedFilesIn(nameStatus: string) {
	return nameStatus
		.split('\n')
		.filter((line) => line !== '')
		.map((line) => line.split('\t').at(-1) ?? '')
		.filter((file) => !OUTSIDE_CHANGES.some((prefix) => file.startsWith(prefix)));
}
