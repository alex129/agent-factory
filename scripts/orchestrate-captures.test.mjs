import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { disposeFixtureProjects } from './fixture-project.mjs';
import {
	git,
	integration,
	launchesOf,
	launchNamesOf,
	launchOf,
	launchText,
	okNext,
	onlyUnitKinds,
	PRODUCTION,
	read,
	rolesOf,
	write,
	writeSummary,
} from './fixture-run/project.mjs';
import { cycleDone, DELIVER_ANSWER, RESULT_FILE, reportOf, requestChange, reviewReport, submit, verifyReport } from './fixture-run/turns.mjs';

after(() => disposeFixtureProjects());

describe('next: the captures of a delivery', () => {
	const CAPTURE_TEST = 'apps/api/evidence/total.test.ts';
	const IGNORED = 'apps/api/ui-evidence/EVAL-1/01-total.png';
	const OTHER_ISSUE = 'apps/api/ui-evidence/EVAL-2/01-total.png';
	const TRACKED = 'apps/api/ui-evidence/EVAL-1/00-kept.png';
	const UNIGNORED = 'shots/ui-evidence/EVAL-1/02-loose.png';

	const evidenceKind = (binding) => {
		binding.environments
			.find((entry) => entry.id === 'backend')
			.tests.push({
				id: 'evidence',
				files: ['apps/api/evidence/**/*.test.ts'],
				skill: 'api-handlers',
				run_file: 'pnpm playwright test <file>',
				captures: true,
				in_session: true,
			});
	};
	const captures = (binding) => {
		onlyUnitKinds(binding);
		evidenceKind(binding);
	};
	const capturesAndSessionless = (binding) => {
		integration(binding);
		evidenceKind(binding);
	};
	const unpublished = (binding) => {
		captures(binding);
		binding.ci.ui_evidence.branch = 'none';
	};

	const present = (run, file) => existsSync(join(run.root, file));

	function takeCaptures(run) {
		for (const file of [IGNORED, OTHER_ISSUE]) write(run.root, file, 'png');
	}

	function approved(binding = captures, flags) {
		const { run, result } = cycleDone({
			binding,
			baseFiles: { 'apps/api/.gitignore': 'ui-evidence/\n' },
			created: [CAPTURE_TEST],
			arrange: (started) => {
				write(started.root, CAPTURE_TEST, 'export const evidence = 1;\n');
				write(started.root, TRACKED, 'png');
				git(started.root, 'add', '--force', '--', TRACKED);
				git(started.root, 'commit', '--quiet', '-m', 'keep a capture');
				write(started.root, UNIGNORED, 'png');
			},
		});
		verifyReport(run, launchOf(result, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		writeSummary(run);
		takeCaptures(run);
		run.flags = flags;
		return { run };
	}

	function deliveredCaptures(binding) {
		const { run } = approved(binding);
		return { run, result: okNext(run) };
	}

	const listedFiles = (run, result) =>
		launchText(run, result, 'verify-runner')
			.split('\nFiles:\n')[1]
			.split('\n')
			.filter((line) => line.startsWith('- '));

	const finalRunOfResult = (run) => read(run.root, RESULT_FILE).match(/^Final run: (.+)$/m)?.[1];

	function finishDelivery(run, result) {
		for (const launch of launchesOf(result.stdout))
			submit(run, launch, launch.role === 'deliverer' ? 'Status: done\n\n## Delivery\n' : 'Status: done\n');
		okNext(run);
	}

	function changedAfterDelivery(run, turn) {
		const { verification } = requestChange(run, PRODUCTION, turn);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		writeSummary(run);
		takeCaptures(run);
		return okNext(run);
	}

	function relaunchedAfterFix(binding) {
		const { run, result } = deliveredCaptures(binding);
		finishDelivery(run, result);
		return { run, first: result, second: changedAfterDelivery(run, 1) };
	}

	test('should list the files of a capture kind in the final run, asking for no impacted list, when every kind runs in session', () => {
		const { run, result } = deliveredCaptures();

		assert.deepEqual(rolesOf(result.stdout), ['deliverer', 'verify-runner']);
		assert.deepEqual(listedFiles(run, result), [`- ${CAPTURE_TEST}`]);
		assert.match(finalRunOfResult(run), /^running — /);
		assert.equal(present(run, '.agent-runs/answer_final.md'), false);
	});

	test('should add the capture files to the impacted files when a kind does not run in session', () => {
		const { run } = approved(capturesAndSessionless);
		const asked = okNext(run);
		write(run.root, '.agent-runs/answer_final.md', 'None\n');

		const result = okNext(run);

		assert.match(asked.stdout, /answer_final\.md/);
		assert.deepEqual(listedFiles(run, result), [`- ${CAPTURE_TEST}`]);
	});

	test('should launch no final run and delete no capture when the evidence branch is none', () => {
		const { run, result } = deliveredCaptures(unpublished);

		assert.deepEqual(rolesOf(result.stdout), ['deliverer']);
		assert.equal(present(run, IGNORED), true);
	});

	test('should launch no capture run and delete no capture when the run has no pull request', () => {
		const { run } = approved(captures, ['--no-pr']);

		const result = okNext(run);

		assert.deepEqual(rolesOf(result.stdout), []);
		assert.equal(present(run, IGNORED), true);
	});

	test('should delete only the ignored captures of the issue folders when the capture run is first launched', () => {
		const { run } = deliveredCaptures();

		assert.deepEqual(
			[IGNORED, OTHER_ISSUE, TRACKED, UNIGNORED].map((file) => present(run, file)),
			[false, true, true, true],
		);
	});

	test('should keep the captures the run takes when the engine replays the walk', () => {
		const { run } = deliveredCaptures();
		const deletedFirst = !present(run, IGNORED);
		takeCaptures(run);

		okNext(run);

		assert.equal(deletedFirst, true);
		assert.equal(present(run, IGNORED), true);
	});

	test('should launch the capture files again with a report of their own when the relaunch follows a fix', () => {
		const { run, first, second } = relaunchedAfterFix();

		assert.deepEqual(rolesOf(second.stdout), ['deliverer', 'verify-runner']);
		const report = reportOf(run, launchOf(second, 'verify-runner'));
		assert.notEqual(report, reportOf(run, launchOf(first, 'verify-runner')));
		assert.deepEqual(listedFiles(run, second), [`- ${CAPTURE_TEST}`]);
		assert.equal(finalRunOfResult(run), `running — ${report}`);
		assert.equal(present(run, IGNORED), false);
	});

	test('should give the capture run of a second fix another report when it follows the second delivery', () => {
		const { run, first, second } = relaunchedAfterFix();
		const reports = [first, second].map((result) => reportOf(run, launchOf(result, 'verify-runner')));
		finishDelivery(run, second);

		const third = changedAfterDelivery(run, 2);

		assert.deepEqual(rolesOf(third.stdout), ['deliverer', 'verify-runner']);
		assert.equal(reports.includes(reportOf(run, launchOf(third, 'verify-runner'))), false);
		assert.equal(present(run, IGNORED), false);
	});

	const FIRST_REPORT = '.agent-runs/verify_none_final1.md';

	const IMPACTED = 'apps/api/integration/total.test.ts';

	function firstDelivery() {
		const { run } = approved(capturesAndSessionless);
		okNext(run);
		write(run.root, '.agent-runs/answer_final.md', `${IMPACTED}\n`);
		return { run, result: okNext(run) };
	}

	function handBack(run, result, kind) {
		const items = `- ${kind} — the run failed — CI loop`;
		for (const launch of launchesOf(result.stdout))
			submit(run, launch, launch.role === 'deliverer' ? `Status: blocked\n\n## Delivery\n\n### Handback\n${items}\n` : 'Status: done\n');
		okNext(run);
	}

	function finalRunAfterFix(run, turn) {
		const result = changedAfterDelivery(run, turn);
		return { result, line: finalRunOfResult(run), report: reportOf(run, launchOf(result, 'verify-runner')) };
	}

	function handedBackAfterDelivery(...kinds) {
		let { run, result } = firstDelivery();
		return kinds.map((kind, index) => {
			handBack(run, result, kind);
			const fixed = finalRunAfterFix(run, index + 1);
			result = fixed.result;
			return fixed;
		});
	}

	test('should keep the first final report named beside the capture report when the deliverer stops before resolving it', () => {
		const [second, third] = handedBackAfterDelivery('ci', 'ci');

		assert.equal(second.line, `running — ${FIRST_REPORT}, ${second.report}`);
		assert.equal(third.line, `running — ${FIRST_REPORT}, ${third.report}`);
	});

	test('should name only the capture report when the deliverer handed the first one back as final-run', () => {
		const [second, third] = handedBackAfterDelivery('final-run', 'ci');

		assert.equal(second.line, `running — ${second.report}`);
		assert.equal(third.line, `running — ${third.report}`);
	});

	test('should name only the capture report when an earlier turn than the previous one handed the first one back', () => {
		const { run, result } = firstDelivery();
		handBack(run, result, 'final-run');
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');
		handBack(run, okNext(run), 'ci');

		const third = finalRunAfterFix(run, 2);

		assert.equal(third.line, `running — ${third.report}`);
	});

	for (const item of ['kind: final-run', '**final-run**'])
		test(`should name only the capture report when the handback item reads ${item}`, () => {
			const [second] = handedBackAfterDelivery(item);

			assert.equal(second.line, `running — ${second.report}`);
		});

	for (const item of ['ci — see job - final-run', 'final-runner'])
		test(`should keep the first final report named when the handback item reads ${item}`, () => {
			const [second] = handedBackAfterDelivery(item);

			assert.equal(second.line, `running — ${FIRST_REPORT}, ${second.report}`);
		});

	test('should launch no capture run when the answer is Relaunch with no change', () => {
		const { run, result } = deliveredCaptures();
		const report = reportOf(run, launchOf(result, 'verify-runner'));
		finishDelivery(run, result);
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');
		takeCaptures(run);

		const relaunch = okNext(run);

		assert.deepEqual(launchNamesOf(relaunch), ['deliver-r2']);
		assert.equal(finalRunOfResult(run), `running — ${report}`);
		assert.equal(present(run, IGNORED), true);
	});

	test('should launch only the deliverer after a fix when the evidence branch is none', () => {
		const { run, second } = relaunchedAfterFix(unpublished);

		assert.deepEqual(launchNamesOf(second), ['deliver-r2']);
		assert.equal(present(run, IGNORED), true);
	});
});
