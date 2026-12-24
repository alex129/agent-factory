import fs from 'node:fs';
import path from 'node:path';
import { assertTokensResolved, type ProjectBinding } from '../project-binding.ts';
import { renderBatchText } from './batch-skills.ts';
import { readDirFiles, textFile } from './files.ts';
import { readRoleBody } from './includes.ts';
import { renderProjectText, renderRoleBody } from './project-text.ts';
import type { BatchContext, Tokens } from './types.ts';

const MODE_SOURCES_DIR = 'modes';

const INLINE_INCLUDE_TOKEN = /\{\{include:[a-z0-9-]+\}\}/g;

export type RoleRendering = { coreDir: string; binding: ProjectBinding; tokens: Tokens; batch: BatchContext };

export function renderRole({ coreDir, binding, tokens, batch }: RoleRendering, role: string) {
	const file = `.agent-factory/core/roles/${role}.md`;
	const rendered = renderBatchText(renderRoleBody(renderProjectText(readRoleBody(coreDir, role), binding, file, batch.slotsDir), tokens), batch);
	assertTokensResolved(rendered.replace(INLINE_INCLUDE_TOKEN, ''), file);
	return rendered;
}

export function buildModeFiles(rendering: RoleRendering, modesDir: string) {
	const sourcesDir = path.join(rendering.coreDir, 'roles', MODE_SOURCES_DIR);
	if (!fs.existsSync(sourcesDir)) return [];
	return readDirFiles(sourcesDir, MODE_SOURCES_DIR)
		.filter((entry) => entry.path.endsWith('.md'))
		.map((entry) => textFile(`${modesDir}${entry.path.slice(MODE_SOURCES_DIR.length)}`, renderRole(rendering, entry.path.slice(0, -'.md'.length))));
}
