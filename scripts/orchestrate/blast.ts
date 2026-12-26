import { halt } from './blocks.ts';
import { environmentOfFile, unique } from './environments.ts';
import { append, gitOut, has, read, runFiles, tool, write } from './io.ts';
import { BLAST_TESTS, envOfTest, inReview } from './listed-tests.ts';
import { answerFile } from './paths.ts';
import { blockStart, changedSince } from './repository.ts';
import type { Run } from './types.ts';

const BLAST_HEADING = '## Location knowledge (step 7.8)';
const CONSUMERS_HEADING = '## consumers';

function consumersOf(run: Run, file: string): string {
	if (!has(run, file)) return `${file}: deleted`;
	const result = tool(run, ['./ctx.mjs', './context/ctx.ts'], ['--file', file, '--consumers']);
	if (result.status !== 0) return `${file}: ctx failed: ${result.stderr.trim()}`;
	const consumers = result.stdout.slice(result.stdout.lastIndexOf(`\n${CONSUMERS_HEADING}\n`) + 1).trimEnd();
	return `## file ${file}\n${consumers}`;
}

function withoutGenerated(run: Run, files: string[]): string[] {
	const fields = gitOut(run, 'check-attr', '-z', 'linguist-generated', '--', ...files).split('\0');
	const generated = new Set(fields.filter((_, index) => index % 3 === 0 && ['set', 'true'].includes(fields[index + 2])));
	return files.filter((file) => !generated.has(file));
}

function writeConsumerTests(run: Run, consumers: string[]) {
	if (has(run, BLAST_TESTS)) return;
	const lines = consumers.flatMap((text) => text.split(`\n${CONSUMERS_HEADING}\n`)[1]?.split('\n') ?? []);
	const tests = unique(lines).filter((file) => envOfTest(run, file) !== undefined && has(run, file));
	write(run, BLAST_TESTS, tests.map((file) => `${file}\n`).join(''));
}

function appendConsumers(run: Run, files: string[]) {
	const digests = runFiles(run, /^digest_none_[a-z0-9-]+\.md$/);
	const missing = digests.filter((digest) => !read(run, digest).includes(BLAST_HEADING));
	if (missing.length === 0) return;
	const consumers = files.map((file) => consumersOf(run, file));
	writeConsumerTests(run, consumers);
	const body = [
		BLAST_HEADING,
		'Blast radius (step 7.8): the consumers describe the code before this block, so a dependent it lists may already be changed by the diff.',
		...(consumers.length === 0 ? ['N/A — the block changes no code'] : consumers),
	].join('\n');
	for (const digest of missing) append(run, digest, `\n${body}\n`);
}

export function blastRadius(run: Run) {
	const changed = withoutGenerated(run, changedSince(run, blockStart(run)));
	appendConsumers(run, changed);
	const codeChanged = changed.some((file) => environmentOfFile(run, file) !== undefined);
	if (codeChanged && !has(run, answerFile('blast')) && !inReview(run))
		halt(run, {
			id: 'blast-radius',
			title: `complete the blast radius in every digest, then write ${answerFile('blast')} with its ## Tests section`,
			fragments: ['blast-radius'],
		});
}
