import { isEntry } from '../hooks/lib/hook-entry.ts';
import { repositoryRoot } from '../hooks/lib/project-root.ts';
import { loadProjectBinding, type ProjectBinding } from './project-binding.ts';
import { changedTargets, referencesOf, SYMBOL_LIMIT } from './refs/ask.ts';
import { changedFiles } from './refs/changed.ts';
import { type Question, questionOf, USAGE, UsageError } from './refs/options.ts';
import { recordCall } from './refs/record.ts';
import { type Answered, filesOf, textOf } from './refs/render.ts';
import { openSession, type Session } from './refs/serena.ts';
import { oneLine } from './refs/text.ts';

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_USAGE = 2;
const TIME_LIMIT_MS = 90_000;

type Writer = { write(text: string): unknown };

export type RefsContext = { cwd: string; env: NodeJS.ProcessEnv; stdout: Writer; stderr: Writer; timeoutMs?: number };

type Call = { root: string; binding: ProjectBinding; languages: string[]; question: Question; context: RefsContext };

async function answeredBy(session: Session, root: string, question: Question, files: ReturnType<typeof changedFiles>): Promise<Answered> {
	if (question.form === 'symbols') return { results: await referencesOf(session, root, question.targets), unread: [], notAsked: 0 };
	const { targets, unread } = await changedTargets(session, files);
	const results = await referencesOf(session, root, targets.slice(0, SYMBOL_LIMIT));
	return { results, unread, notAsked: Math.max(0, targets.length - SYMBOL_LIMIT) };
}

async function answerOf({ root, binding, languages, question, context }: Call): Promise<Answered> {
	const files = question.form === 'changed' ? changedFiles(root, binding, question.base) : [];
	if (question.form === 'changed' && files.length === 0) return { results: [], unread: [], notAsked: 0 };
	const session = await openSession({ root, languages, env: context.env, timeoutMs: context.timeoutMs ?? TIME_LIMIT_MS });
	try {
		return await answeredBy(session, root, question, files);
	} finally {
		await session.close();
	}
}

async function answerAndRecord(call: Call) {
	const { root, question, context } = call;
	const started = Date.now();
	const record = (results: Answered['results'], ok: boolean) => {
		try {
			recordCall(root, { form: question.form, results, ms: Date.now() - started, ok });
		} catch {
			return;
		}
	};
	let answered: Answered;
	try {
		answered = await answerOf(call);
	} catch (error) {
		record([], false);
		throw error;
	}
	const text = textOf(answered);
	context.stdout.write(`${question.json ? JSON.stringify({ text, files: filesOf(answered) }) : text}\n`);
	record(answered.results, true);
}

export async function main(argv: string[], context: RefsContext): Promise<number> {
	try {
		const question = questionOf(argv);
		const root = repositoryRoot(context.cwd);
		const binding = loadProjectBinding(root);
		if (binding.lsp === undefined) throw new Error('lsp is not declared');
		await answerAndRecord({ root, binding, languages: binding.lsp.languages, question, context });
		return EXIT_OK;
	} catch (error) {
		const isUsage = error instanceof UsageError;
		context.stderr.write(`refs: ${oneLine((error as Error).message)}\n${isUsage ? `${USAGE}\n` : ''}`);
		return isUsage ? EXIT_USAGE : EXIT_ERROR;
	}
}

if (isEntry(import.meta.url)) {
	main(process.argv.slice(2), { cwd: process.cwd(), env: process.env, stdout: process.stdout, stderr: process.stderr }).then((code) => {
		process.exitCode = code;
	});
}
