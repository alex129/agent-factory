const PACKAGE_EXCLUDED = ['evals/', 'harness/', '.agent-factory/', '.claude/', '.codex/', '.agents/', '.github/', 'CLAUDE.md', 'AGENTS.md'];

export function selectGenericSources(fileList: string[], published: string[]) {
	return fileList.filter((file) => !PACKAGE_EXCLUDED.some((excluded) => file === excluded || file.startsWith(excluded)));
}
