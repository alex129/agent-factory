import { resolve } from 'node:path';
import { type Context, targetContext } from './danger-context.ts';
import { ALWAYS_DENY, type Rule, RULES } from './danger-rules.ts';
import { projectRoot } from './project-root.ts';
import { expand } from './shell-unwrap.ts';
import { verifiedCall } from './verify-wrapper.ts';

const CODEX_EXIT_STATUS = 2;

export type Decision = { exitCode: number; stdout?: string; stderr?: string };

const deniesAlways = (rule: Rule) => rule.always === ALWAYS_DENY;

function firstSegmentRule(rules: Rule[], argvs: string[][], context: Context) {
	const matchers = rules.flatMap((rule) => (rule.match === undefined ? [] : [{ rule, test: rule.match(context) }]));
	for (const argv of argvs) {
		const hit = matchers.find(({ test }) => test(argv));
		if (hit) return hit.rule;
	}
	return null;
}

const firstCommandRule = (rules: Rule[], command: string, argvs: string[][]) =>
	rules.find((rule) => rule.matchCommand?.(command, argvs) === true) ?? null;

function expandVerified(command: string): string[][] {
	return expand(command)
		.filter((argv) => argv.length > 0)
		.flatMap((argv) => {
			const call = verifiedCall(argv);
			return call === null ? [argv] : [argv, ...expandVerified(call.command)];
		});
}

function matchingRule(command: string, cwd: string, root: string) {
	const context = targetContext(cwd, root);
	const argvs = expandVerified(command);
	const confirmable = RULES.filter((rule) => !deniesAlways(rule));
	const retryable = RULES.filter(deniesAlways);
	return firstSegmentRule(confirmable, argvs, context) ?? firstSegmentRule(retryable, argvs, context) ?? firstCommandRule(retryable, command, argvs);
}

function isAttended(env: NodeJS.ProcessEnv) {
	if (env.CLAUDE_CODE_REMOTE === undefined) return true;
	return env.CLAUDE_CODE_REMOTE === 'true' && env.CLAUDE_CODE_SESSION_ATTENDED === '1';
}

const claudeDecision = (permissionDecision: string, permissionDecisionReason: string) =>
	JSON.stringify({
		hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason },
	});

const askReason = (rule: Rule) => `${rule.id}: this command ${rule.why}. It cannot be undone, so the person confirms it.`;

const denyReason = (rule: Rule) =>
	`${rule.id}: this command ${rule.why}, and this session is unattended. Do not run it and do not reach the same result another way. Safe alternative: ${rule.alternative}. Report this denial as an incident in your report instead of retrying.`;

const retryReason = (rule: Rule) =>
	`${rule.id}: this command ${rule.why}. Do not ask the person; rewrite the command and run it again: ${rule.alternative}.`;

const codexReason = (rule: Rule) => (deniesAlways(rule) ? retryReason(rule) : `${rule.id}: irreversible; ask the person in chat — they run it`);

function claudeRuleDecision(rule: Rule, env: NodeJS.ProcessEnv) {
	if (deniesAlways(rule)) return claudeDecision('deny', retryReason(rule));
	return isAttended(env) ? claudeDecision('ask', askReason(rule)) : claudeDecision('deny', denyReason(rule));
}

function render(rule: Rule, env: NodeJS.ProcessEnv): Decision {
	if (env.HARNESS_PROVIDER === 'codex') return { exitCode: CODEX_EXIT_STATUS, stderr: `${codexReason(rule)}\n` };
	return { exitCode: 0, stdout: claudeRuleDecision(rule, env) };
}

export function decideDanger(payload: { cwd?: unknown; tool_input?: { command?: unknown } } | null, env: NodeJS.ProcessEnv): Decision | undefined {
	const command = payload?.tool_input?.command;
	if (typeof command !== 'string' || command.trim() === '') return undefined;
	const cwd = resolve(typeof payload?.cwd === 'string' && payload.cwd !== '' ? payload.cwd : process.cwd());
	const rule = matchingRule(command, cwd, projectRoot(payload, env));
	return rule === null ? undefined : render(rule, env);
}
