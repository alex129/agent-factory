import { pathToFileURL } from 'node:url';
import { configured, listCaptures } from './captures.ts';
import type { Binding } from './orchestrate/types.ts';
import { loadRepositoryBinding } from './project-binding.ts';
import { pushEvidence } from './publish-evidence/branch.ts';
import { commentBody, countsOf, groupByEnvironment } from './publish-evidence/comment.ts';
import { galleryPages } from './publish-evidence/gallery.ts';
import { type Comment, type GitHub, github } from './publish-evidence/github.ts';
import { retryingServerErrors } from './retry.ts';

const EXIT_USAGE = 2;
const USAGE = 'Usage: publish-evidence.mjs --repo <owner/repo> --pr <n> --sha <sha> --issue <id>… [--keep <reason>]';
const REQUIRED = ['--repo', '--pr', '--sha', '--issue'];
const OPTIONS = [...REQUIRED, '--keep'];
const COMMENT_RETRIES = 3;
const COMMENT_PAUSE_MS = 1000;

type Options = { repo: string; pr: string; sha: string; issues: string[]; keep?: string };

class NotCaptured extends Error {}

function parseArgs(argv: string[]): Options | undefined {
	const values = new Map<string, string[]>();
	for (let index = 0; index < argv.length; index += 2) {
		const [name, value] = argv.slice(index, index + 2);
		if (!OPTIONS.includes(name) || !value?.trim()) return undefined;
		values.set(name, [...(values.get(name) ?? []), value]);
	}
	if (!REQUIRED.every((name) => values.has(name))) return undefined;
	const last = (name: string) => values.get(name)?.at(-1) as string;
	return {
		repo: last('--repo'),
		pr: last('--pr'),
		sha: last('--sha'),
		issues: values.get('--issue') as string[],
		keep: values.get('--keep')?.at(-1),
	};
}

function settingsOf() {
	const binding = loadRepositoryBinding();
	const branch = configured(binding.ci.ui_evidence?.branch);
	if (branch === undefined) throw new NotCaptured('publication is off (ci.ui_evidence.branch is none)');
	const forgeUrl = configured(binding.ci.forge_url);
	const marker = configured(binding.ci.ui_evidence?.comment_marker);
	if (configured(binding.ci.forge) === undefined || forgeUrl === undefined) throw new NotCaptured('the project has no forge');
	if (marker === undefined) throw new NotCaptured('ci.ui_evidence.comment_marker is none');
	return { binding: binding as unknown as Binding, dir: binding.tests.ui_evidence_dir, branch, forgeUrl, marker };
}

const commentOf = (hub: GitHub, pr: string, marker: string) => hub.comments(pr).find((comment) => comment.body.startsWith(marker));

type CommentWrite = { pr: string; marker: string; body: string; existing: Comment | undefined };

function afterPush<Result>(failure: string, task: (attempt: number) => Result): Result {
	try {
		return retryingServerErrors(task, { retries: COMMENT_RETRIES, pauseMs: COMMENT_PAUSE_MS });
	} catch (error) {
		throw new NotCaptured(`the captures were pushed and ${failure}: ${(error as Error).message}`);
	}
}

const writeComment = (hub: GitHub, { pr, marker, body, existing }: CommentWrite): Comment =>
	afterPush('the comment was not updated', (attempt) => {
		const target = attempt === 0 ? existing : commentOf(hub, pr, marker);
		return target ? hub.editComment(target.id, body) : hub.createComment(pr, body);
	});

function confirmStored(hub: GitHub, { id, html_url }: Comment, body: string) {
	const stored = afterPush('the comment could not be read back', () => hub.comment(id));
	if (!stored.body.replaceAll('\r\n', '\n').startsWith(body))
		throw new NotCaptured(`the captures were pushed and the comment was stored altered: ${html_url}`);
}

function publish(cwd: string, options: Options): string {
	const { binding, dir, branch, forgeUrl, marker } = settingsOf();
	const { repo, pr, sha, issues, keep } = options;
	const captures = listCaptures(cwd, { dir, issues }, ['--cached', '--others']);
	if (captures.length === 0 && keep !== undefined) throw new NotCaptured(keep);
	const hub = github(cwd, repo);
	if (hub.isFork(pr)) throw new NotCaptured('the pull request comes from a fork');
	if (captures.length === 0) {
		const stale = commentOf(hub, pr, marker);
		if (stale) hub.deleteComment(stale.id);
		return 'n/a — no UI change';
	}
	const existing = commentOf(hub, pr, marker);
	const groups = groupByEnvironment(binding, captures);
	const pages = galleryPages({ pr, sha }, groups);
	pushEvidence(cwd, { branch, pr, sha, captures, pages, openPulls: hub.openPulls });
	const body = commentBody(marker, { forgeUrl, repo, branch, pr, sha }, groups);
	const comment = writeComment(hub, { pr, marker, body, existing });
	confirmStored(hub, comment, body);
	return `published (${countsOf(groups)}) — ${comment.html_url}`;
}

function outcomeOf(cwd: string, options: Options): string {
	try {
		return publish(cwd, options);
	} catch (error) {
		return `not captured — ${(error as Error).message.replace(/\s+/g, ' ').trim()}`;
	}
}

export function publishEvidence(argv: string[]): number {
	const options = parseArgs(argv);
	if (options === undefined) {
		process.stderr.write(`${USAGE}\n`);
		return EXIT_USAGE;
	}
	process.stdout.write(`${outcomeOf(process.cwd(), options)}\n`);
	return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = publishEvidence(process.argv.slice(2));
}
