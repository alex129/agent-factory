import { parseMetricsFile } from '../../scripts/run-metrics-block.mjs';
import { PROCESS_COUNTERS } from './aggregate.ts';
import { processChecksFromRecords } from './graders.ts';
import { readRunMetricsText, subagentsOf } from './records.ts';
import { finalCommandsPass, recordedRedCommits, redTestsFailInRed, redTestsPassAtFinal } from './red-commits.ts';
import type { Binding, CaseSpec, Counters } from './types.ts';

interface Graded {
	workdir: string;
	final: string;
	spec?: Partial<CaseSpec>;
	binding: Binding | null;
}

export function gradeProcess({ workdir, final, spec, binding }: Graded) {
	const metricsText = readRunMetricsText(workdir);
	const commits = recordedRedCommits(workdir, binding, metricsText);
	const redExempt = spec?.process?.red === false;
	const redBinding = binding?.tests?.unit?.files === undefined ? null : binding;
	const redAtFinal = !redExempt && redBinding !== null && redTestsPassAtFinal(workdir, redBinding, commits);
	const finalVerified = finalCommandsPass(workdir, binding);
	const redFailsInRed = redAtFinal && redBinding !== null && redTestsFailInRed(workdir, redBinding, { commits, final });
	const extra = [...(redExempt ? [] : [{ id: 'P5', pass: redFailsInRed }]), { id: 'P7', pass: finalVerified }];
	const checks = [...processChecksFromRecords({ metricsText, ...(spec === undefined ? {} : { spec }) }), ...extra].sort((a, b) =>
		a.id.localeCompare(b.id),
	);
	const metrics = parseMetricsFile(metricsText);
	const counters: Counters = Object.fromEntries(PROCESS_COUNTERS.map((key) => [key, key === 'agents' ? subagentsOf(workdir) : metrics.counts[key]]));
	return { pass: checks.every((check) => check.pass), checks, counters };
}
