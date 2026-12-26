import { escapeRegExp } from '../escape-regexp.ts';
import { CLAUDE_MODES_DIR, CODEX_MODES_DIR } from './layout.ts';

const GITATTRIBUTES_BEGIN = '# BEGIN harness-generated (managed by .agent-factory/bin/build.mjs)';
const GITATTRIBUTES_END = '# END harness-generated';

function gitattributesEntries(ruleApps: string[]) {
	return [
		'.claude/agents/** linguist-generated=true',
		`${CLAUDE_MODES_DIR}/** linguist-generated=true`,
		'.claude/skills/** linguist-generated=true',
		'.claude/rules/** linguist-generated=true',
		'.claude/settings.json linguist-generated=true',
		'.agent-factory/binding.json linguist-generated=true',
		'.agent-factory/core/** linguist-generated=true',
		'.agent-factory/bin/** linguist-generated=true',
		'.agent-factory/core.sha256 linguist-generated=true',
		'.agent-factory/version linguist-generated=true',
		'CLAUDE.md linguist-generated=true',
		'.codex/agents/** linguist-generated=true',
		`${CODEX_MODES_DIR}/** linguist-generated=true`,
		'.codex/hooks/** linguist-generated=true',
		'.codex/skills/** linguist-generated=true',
		'.codex/config.toml linguist-generated=true',
		'.codex/hooks.json linguist-generated=true',
		'AGENTS.md linguist-generated=true',
		...ruleApps.map((app) => `apps/${app}/AGENTS.md linguist-generated=true`),
	];
}

const GITIGNORE_BEGIN = '# BEGIN harness-generated (managed by .agent-factory/bin/build.mjs)';
const GITIGNORE_END = '# END harness-generated';
const GITIGNORE_ENTRIES = [
	'.agent-factory/previous/',
	'!.agent-factory/core/',
	'!.agent-factory/core/**',
	'!.agent-factory/bin/',
	'!.agent-factory/bin/**',
	'.codex/sessions/',
	'.codex/history/',
	'.codex/history.jsonl',
	'.codex/log/',
	'.codex/logs/',
	'.codex/*.log',
	'.codex/trust.json',
];

export function applyGitattributes(current: string, ruleApps: string[]) {
	const marker = new RegExp(`\\n?${escapeRegExp(GITATTRIBUTES_BEGIN)}[\\s\\S]*?${escapeRegExp(GITATTRIBUTES_END)}\\n?`);
	let base = current.replace(marker, '');
	if (!base.endsWith('\n')) base += '\n';
	const block = `${[GITATTRIBUTES_BEGIN, ...gitattributesEntries(ruleApps), GITATTRIBUTES_END].join('\n')}\n`;
	return `${base}\n${block}`;
}

export function applyGitignore(current: string) {
	const marker = new RegExp(`\\n?${escapeRegExp(GITIGNORE_BEGIN)}[\\s\\S]*?${escapeRegExp(GITIGNORE_END)}\\n?`);
	let base = current.replace(marker, '');
	if (!base.endsWith('\n')) base += '\n';
	const block = `${[GITIGNORE_BEGIN, ...GITIGNORE_ENTRIES, GITIGNORE_END].join('\n')}\n`;
	return `${base}\n${block}`;
}
