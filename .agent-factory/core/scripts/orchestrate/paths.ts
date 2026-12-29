import { PROTECTED_LOCK_NAME } from '../../hooks/lib/protected-lock.ts';
import { RUNS } from '../run-state/record.ts';

export const PLAN = `${RUNS}/plan_none.md`;
export const SUMMARY = `${RUNS}/summary_none.md`;
export const RESULT = `${RUNS}/result_none.md`;
export const STOPPED = `${RUNS}/end_stopped.md`;
export const PROTECTED_LOCK = `${RUNS}/${PROTECTED_LOCK_NAME}`;
export const ENGINE = 'node .agent-factory/bin/orchestrate.mjs';

export const fixList = (name: string) => `${RUNS}/fixlist_${name}.md`;

export const launchFile = (name: string) => `${RUNS}/launch_${name}.md`;

export const answerFile = (name: string) => `${RUNS}/answer_${name}.md`;

export const lockFile = (env: string) => `${RUNS}/red-lock_${env}.md`;

export const digestOf = (change: string, env: string) => `${RUNS}/digest_${change}_${env}.md`;

export const designIndex = (change: string) => `${RUNS}/design_${change}/index.md`;

export const FIX_NUMBERS = `${RUNS}/fix-numbers_none.md`;
