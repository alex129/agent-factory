const EXEC_PREFIXES: Record<string, string> = { pnpm: 'pnpm exec', npm: 'npx', yarn: 'yarn', bun: 'bunx' };
const FILES = '<file> <file> …';

export type Binding = Record<string, Record<string, unknown>>;

export interface Detected {
	binding: Binding;
	baseBranchCandidates: string[];
}

function slugify(text: string) {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

export function deriveTelemetry(productName: string) {
	const slug = slugify(productName);
	return { receiver_id: `${slug}-otel-receiver`, events_log: `~/.cache/${slug}/otel-events.jsonl` };
}

export function formatterFor(configs: string[], manager: string | undefined): Record<string, unknown> {
	if (configs.length === 0) return {};
	const has = (pattern: RegExp) => configs.some((name) => pattern.test(name));
	const exec = EXEC_PREFIXES[manager ?? 'npm'] ?? EXEC_PREFIXES.npm;
	if (has(/^biome\.jsonc?$/)) {
		return {
			pre_commit_format: `${exec} biome format --write`,
			format_files: `${exec} biome check --write --files-ignore-unknown=true --no-errors-on-unmatched ${FILES}`,
			lint_files: `${exec} biome lint ${FILES}`,
			lint_config: configs,
		};
	}
	const eslint = has(/^eslint\.config\./) || has(/^\.eslintrc/);
	const prettier = has(/^\.prettierrc/) || has(/^prettier\.config\./);
	const formatter: Record<string, unknown> = { lint_config: configs };
	if (prettier) formatter.pre_commit_format = `${exec} prettier --write`;
	if (prettier) formatter.format_files = `${exec} prettier --write ${FILES}`;
	else if (eslint) formatter.format_files = `${exec} eslint --fix ${FILES}`;
	if (eslint) formatter.lint_files = `${exec} eslint ${FILES}`;
	else if (prettier) formatter.lint_files = `${exec} prettier --check ${FILES}`;
	return formatter;
}
