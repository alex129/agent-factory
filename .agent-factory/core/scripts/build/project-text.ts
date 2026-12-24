import path from 'node:path';
import { type ProjectBinding, renderProjectBlocks, renderProjectSlots, renderProjectTokens } from '../project-binding.ts';
import { PROJECT_BLOCK_RENDERERS } from './block-renderers.ts';
import { readText } from './files.ts';
import type { Tokens } from './types.ts';

export function renderRoleBody(body: string, tokens: Tokens) {
	let rendered = body;
	for (const [token, value] of Object.entries(tokens)) {
		rendered = rendered.split(token).join(value);
	}
	return rendered;
}

export function renderProjectText(text: string, binding: ProjectBinding, file: string, slotsDir?: string): string {
	const renderSlot = (slot: string, name: string) => renderProjectText(slot, binding, `harness/slots/${name}.md`);
	const withSlots = slotsDir === undefined ? text : renderProjectSlots(text, slotsDir, renderSlot);
	return renderProjectTokens(renderProjectBlocks(withSlots, binding, PROJECT_BLOCK_RENDERERS, file), binding, file);
}

export function renderInstructions(harnessDir: string, binding: ProjectBinding) {
	return renderProjectText(readText(path.join(harnessDir, 'instructions.md')), binding, 'harness/instructions.md');
}

export function renderRule(harnessDir: string, app: string, binding: ProjectBinding) {
	return renderProjectText(readText(path.join(harnessDir, 'rules', `${app}.md`)), binding, `harness/rules/${app}.md`);
}

export function productLine(binding: ProjectBinding) {
	return `${binding.product.name}: ${binding.product.description}`;
}
