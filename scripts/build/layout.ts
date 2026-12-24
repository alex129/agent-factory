import fs from 'node:fs';
import path from 'node:path';

export const CORE_DIR_NAME = 'agent-factory';
export const INSTALLED_DIR = '.agent-factory';
export const INSTALLED_CORE_DIR = '.agent-factory/core';
export const MANIFEST_DIRS = ['bin', 'core'];
export const CORE_MANIFEST_FILE = '.agent-factory/core.sha256';
export const PROJECT_HOOKS_DIR = path.join('harness', 'hooks');
export const PROJECT_SKILLS_DIR = path.join('.agents', 'skills');
export const PROJECT_SLOTS_DIR = path.join('harness', 'slots');
export const PROJECT_HOOK_PATH = '$CLAUDE_PROJECT_DIR/harness/hooks';
export const PROJECT_HOOKS_ORIGIN = 'harness/project.yaml › hooks';
export const PROJECT_HOOK_EXTENSION = '.sh';
export const CORE_HOOK_EXTENSION = '.mjs';
export const SOURCE_HOOK_EXTENSION = '.ts';
export const INSTALLED_HOOKS_DIR = '.agent-factory/bin/hooks';
export const CLAUDE_SKILLS_DIR = '.claude/skills';
export const CODEX_SKILLS_DIR = '.codex/skills';
export const CLAUDE_MODES_DIR = '.claude/agent-modes';
export const CODEX_MODES_DIR = '.codex/agent-modes';

export function coreDirOf(repoRoot: string) {
	const installed = path.join(repoRoot, INSTALLED_CORE_DIR);
	return fs.existsSync(installed) ? installed : path.join(repoRoot, CORE_DIR_NAME);
}
