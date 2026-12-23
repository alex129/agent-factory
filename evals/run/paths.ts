import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURE_DIR = join(PACKAGE_ROOT, 'evals/fixture');
export const CASES_DIR = join(PACKAGE_ROOT, 'evals/cases');
export const PROMPTS_DIR = join(PACKAGE_ROOT, 'evals/prompts');
export const CLI_FILE = join(PACKAGE_ROOT, 'bin/agent-factory.ts');
export const JUDGE_DIR = join(PACKAGE_ROOT, 'evals/judge');
export const JUDGE_PROMPT_FILE = join(JUDGE_DIR, 'prompt.md');
export const JUDGE_SCHEMA_FILE = join(JUDGE_DIR, 'schema.json');
export const DEFAULT_CALIBRATION_FILE = join(JUDGE_DIR, 'calibration.json');
export const DEFAULT_REPO = 'https://github.com/alex129/harness-evals.git';
