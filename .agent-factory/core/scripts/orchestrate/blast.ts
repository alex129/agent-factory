import { RUNS } from '../run-state/record.ts';
import { halt } from './blocks.ts';
import { append, gitOut, has, metrics, read, runFiles, tool } from './io.ts';
import { answerFile } from './paths.ts';
import { blockStart, changedSince } from './repository.ts';
import type { Run } from './types.ts';

const BLAST_HEADING = '## Location knowledge (step 7.8)';
const SIGNATURE = /^([+-])\s*export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([\w$]+)/;

function deletesSymbols(nameStatus: string, diff: string): boolean {
	const statuses = nameStatus.split('\n');
	if (statuses.some((line) => /^[DR]/.test(line) && !line.includes(`\t${RUNS}/`))) return true;
	const signatures = diff.split('\n').flatMap((line) => {
		const match = line.match(SIGNATURE);
		return match === null ? [] : [match];
	});
	const added = new Set(signatures.filter((match) => match[1] === '+').map((match) => match[2]));
	return signatures.some((match) => match[1] === '-' && !added.has(match[2]));
}

function consumersOf(run: Run, file: string): string {
	if (!has(run, file)) return `${file}: deleted`;
	const result = tool(run, ['./ctx.mjs', './context/ctx.mjs'], ['--file', file, '--consumers']);
	return result.status === 0 ? result.stdout.trimEnd() : `${file}: ctx failed: ${result.stderr.trim()}`;
}

function appendConsumers(run: Run, files: string[]) {
	const digests = runFiles(run, /^digest_none_[a-z0-9-]+\.md$/);
	const missing = digests.filter((digest) => !read(run, digest).includes(BLAST_HEADING));
	if (missing.length === 0) return;
	const consumers = files.map((file) => consumersOf(run, file));
	const body = [
		BLAST_HEADING,
		'Blast radius (step 7.8): the consumers describe the code before this block, so a dependent it lists may already be changed by the diff.',
		...(consumers.length === 0 ? ['N/A — the block changes no code'] : consumers),
	].join('\n');
	for (const digest of missing) append(run, digest, `\n${body}\n`);
}

export function blastRadius(run: Run) {
	const base = blockStart(run);
	appendConsumers(run, changedSince(run, base));
	const needsDecision = run.binding.graph !== undefined || deletesSymbols(gitOut(run, 'diff', '--name-status', base), gitOut(run, 'diff', base));
	if (needsDecision && !has(run, answerFile('blast')) && !/^round 1 first start /m.test(metrics(run)))
		halt(run, {
			id: 'blast-radius',
			title: `complete the blast radius in every digest, then write ${answerFile('blast')}`,
			fragments: ['blast-radius'],
		});
}
