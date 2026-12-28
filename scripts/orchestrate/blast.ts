import { consumersSection } from '../context/ctx-file.ts';
import { failureText } from '../context/ctx-options.ts';
import { render } from '../context/ctx-text.ts';
import { oneLine } from '../refs/text.ts';
import { halt } from './blocks.ts';
import { environmentOfFile, outsideRuns, unique } from './environments.ts';
import { append, gitOut, has, read, runFiles, tool, write } from './io.ts';
import { BLAST_TESTS, envOfTest, inReview, isKindFile } from './listed-tests.ts';
import { answerFile } from './paths.ts';
import { blockStart, changedSince } from './repository.ts';
import { accept, accepted } from './run-record.ts';
import type { Run } from './types.ts';

const BLAST_HEADING = '## Location knowledge (step 7.8)';
const UNASKED = 'blast_unasked';
const SIGNATURE = /^([+-])\s*export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([\w$]+)/;

type Consumers = { file: string; text: string; failed: boolean; files: string[] };

type References = { text: string; files: string[] };

const NO_REFERENCES: References = { text: '', files: [] };

function consumersOf(run: Run, file: string): Consumers {
	if (!has(run, file)) return { file, text: `${file}: deleted`, failed: false, files: [] };
	try {
		const consumers = render([consumersSection(run.cwd, file)]).trimEnd();
		return { file, text: `## file ${file}\n${consumers}`, failed: false, files: consumers.split('\n').slice(1) };
	} catch (error) {
		return { file, text: `${file}: ctx failed: ${failureText(error).trim()}`, failed: true, files: [] };
	}
}

function withoutGenerated(run: Run, files: string[]): string[] {
	const fields = gitOut(run, 'check-attr', '-z', 'linguist-generated', '--', ...files).split('\0');
	const generated = new Set(fields.filter((_, index) => index % 3 === 0 && ['set', 'true'].includes(fields[index + 2])));
	return files.filter((file) => !generated.has(file));
}

function referencesSince(run: Run, base: string): References {
	if (run.binding.lsp === undefined) return NO_REFERENCES;
	const result = tool(run, ['./refs.mjs', './refs.ts'], ['--changed', base, '--json']);
	if (result.status === 0) return JSON.parse(result.stdout) as References;
	return { text: `LSP unavailable: ${oneLine(result.stderr.replace(/^refs: /, ''))}`, files: [] };
}

const usersOf = (consumers: Consumers[], references: References) => unique([...consumers.flatMap((consumer) => consumer.files), ...references.files]);

function writeConsumerTests(run: Run, users: string[]) {
	if (has(run, BLAST_TESTS)) return;
	const tests = users.filter((file) => envOfTest(run, file) !== undefined && has(run, file));
	write(run, BLAST_TESTS, tests.map((file) => `${file}\n`).join(''));
}

function appendConsumers(run: Run, digests: string[], consumers: Consumers[], references: References) {
	if (digests.length === 0) return;
	const body = [
		BLAST_HEADING,
		'Blast radius (step 7.8): the consumers describe the code before this block, so a dependent it lists may already be changed by the diff.',
		...(consumers.length === 0 ? ['N/A — the block changes no code'] : consumers.map((consumer) => consumer.text)),
		...(references.text === '' ? [] : [references.text]),
	].join('\n');
	for (const digest of digests) append(run, digest, `\n${body}\n`);
}

function removesCode(run: Run, base: string, changed: string[]): boolean {
	const deleted = outsideRuns(gitOut(run, 'diff', '--name-only', '--no-renames', '--diff-filter=D', base).split('\n'));
	if (deleted.length > 0 && withoutGenerated(run, deleted).length > 0) return true;
	const signatures = gitOut(run, 'diff', base, '--', ...changed)
		.split('\n')
		.flatMap((line) => {
			const match = line.match(SIGNATURE);
			return match === null ? [] : [match];
		});
	const added = new Set(signatures.filter((match) => match[1] === '+').map((match) => match[2]));
	return signatures.some((match) => match[1] === '-' && !added.has(match[2]));
}

function isOutsideUse(run: Run, file: string): boolean {
	return has(run, file) && environmentOfFile(run, file) !== undefined && envOfTest(run, file) === undefined && !isKindFile(run, file);
}

function needsAnswer(run: Run, base: string, changedFiles: string[], { consumers, users }: { consumers: Consumers[]; users: string[] }): boolean {
	const changed = consumers.map((consumer) => consumer.file);
	if (!changed.some((file) => environmentOfFile(run, file) !== undefined)) return false;
	if (run.binding.graph !== undefined || consumers.some((consumer) => consumer.failed)) return true;
	const outside = users.filter((file) => !changedFiles.includes(file));
	return outside.some((file) => isOutsideUse(run, file)) || removesCode(run, base, changed);
}

export function blastRadius(run: Run) {
	const digests = runFiles(run, /^digest_none_[a-z0-9-]+\.md$/).filter((digest) => !read(run, digest).includes(BLAST_HEADING));
	const undecided = !accepted(run, UNASKED) && !has(run, answerFile('blast')) && !inReview(run);
	if (digests.length === 0 && !undecided) return;
	const base = blockStart(run);
	const changedFiles = changedSince(run, base);
	const consumers = withoutGenerated(run, changedFiles).map((file) => consumersOf(run, file));
	const references = referencesSince(run, base);
	const users = usersOf(consumers, references);
	writeConsumerTests(run, users);
	appendConsumers(run, digests, consumers, references);
	if (!undecided) return;
	if (!needsAnswer(run, base, changedFiles, { consumers, users })) return accept(run, UNASKED);
	halt(run, {
		id: 'blast-radius',
		title: `complete the blast radius in every digest, then write ${answerFile('blast')} with its ## Tests section`,
		fragments: ['blast-radius'],
	});
}
