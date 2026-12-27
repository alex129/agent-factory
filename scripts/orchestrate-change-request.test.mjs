import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { disposeFixtureProjects } from './fixture-project.mjs';
import {
	appendMetrics,
	launchNamesOf,
	launchOf,
	metricsOf,
	NOW,
	okNext,
	PRODUCTION,
	read,
	rolesOf,
	write,
	writeSummary,
} from './fixture-run/project.mjs';
import {
	assertApprovedResult,
	changesRequested,
	cycleReport,
	DELIVER_ANSWER,
	delivered,
	delivering,
	FIX_LIST,
	failedLines,
	fixReport,
	launchesRecorded,
	OUT_OF_HAND,
	RESULT_FILE,
	requestChange,
	reviewed,
	reviewReport,
	submit,
	verifyReport,
} from './fixture-run/turns.mjs';
import { main as runState } from './run-state.ts';

after(() => disposeFixtureProjects());

function assertRoundToTheEnd(run, turn = 1) {
	const { launch, verification } = requestChange(run, PRODUCTION, turn);
	assert.equal(launch.name, `handback${turn}`);
	assert.deepEqual(launchNamesOf(verification), [`verify_run${turn + 1}_backend`]);
	verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');

	const review = okNext(run);
	assert.deepEqual(rolesOf(review.stdout), ['reviewer']);
	submit(run, launchOf(review, 'reviewer'), reviewReport());

	const summary = okNext(run);
	assert.match(summary.stdout, /^FRAGMENT summary$/m);
	assert.deepEqual(rolesOf(summary.stdout), []);
	writeSummary(run);

	const delivery = okNext(run);
	assert.deepEqual(launchNamesOf(delivery), [`deliver-r${turn + 1}`]);
	submit(run, launchOf(delivery, 'deliverer'), 'Status: done\n\n## Delivery\n');

	const last = okNext(run);
	assert.match(last.stdout, /^FRAGMENT pr-events$/m);
	assert.doesNotMatch(last.stdout, /^FRAGMENT summary$/m);
	assert.deepEqual(rolesOf(last.stdout), []);
	assert.equal(launchesRecorded(run, /^launch verify_run/).length, turn + 1);
}

function deliveredStopped(word = 'done') {
	const { run } = changesRequested();
	write(run.root, FIX_LIST, OUT_OF_HAND);
	okNext(run);
	const { launch } = delivering({ run });
	submit(run, launch, `Status: ${word}\n\n## Delivery\n`);
	return { run, result: okNext(run) };
}

describe('next: a change requested after approval', () => {
	test('should carry the change to a second delivery when the answer file follows a done delivery', () => {
		const { run } = delivered('done');

		assertRoundToTheEnd(run);
	});

	test('should carry the change to a second delivery when the deliverer handed back a failure', () => {
		const { run } = delivered('blocked');

		assertRoundToTheEnd(run);
	});

	test('should print the last step when a done delivery has no answer file', () => {
		const { result } = delivered('done');

		assert.match(result.stdout, /^Step: done — /m);
		assert.doesNotMatch(result.stdout, /^Then: /m);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should launch one verification for the end check and number the fix round after it when the code is unverified', () => {
		const { run } = reviewed([]);
		write(run.root, PRODUCTION, 'export const total = 3;\n');
		writeSummary(run);
		const check = okNext(run);
		assert.deepEqual(launchNamesOf(check), ['verify_run2_backend']);
		verifyReport(run, launchOf(check, 'verify-runner'), 'PASS');

		const delivery = okNext(run);
		assert.deepEqual(launchNamesOf(delivery), ['deliver']);
		submit(run, launchOf(delivery, 'deliverer'), 'Status: done\n\n## Delivery\n');
		const last = okNext(run);
		const { verification } = requestChange(run);

		assert.deepEqual(rolesOf(last.stdout), []);
		assert.deepEqual(launchNamesOf(verification), ['verify_run3_backend']);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		assert.deepEqual(rolesOf(okNext(run).stdout), ['reviewer']);
		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 3);
	});

	test('should relaunch the deliverer with no fix round when the answer after a done delivery is Relaunch', () => {
		const { run } = delivered('done');
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
		assert.deepEqual(launchesRecorded(run, /^(launch handback|fixRounds )/), []);
	});

	test('should relaunch the deliverer with no fix round when the answer after a blocked delivery is Relaunch', () => {
		const { run } = delivered('blocked');
		write(run.root, DELIVER_ANSWER, 'Relaunch\n');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
		assert.deepEqual(launchesRecorded(run, /^(launch handback|fixRounds )/), []);
	});

	test('should remove a leftover answer file when the deliverer is first launched', () => {
		const { run } = reviewed([]);
		write(run.root, DELIVER_ANSWER, '- a change of an earlier run\n');

		const { launch } = delivering({ run });
		const leftover = existsSync(join(run.root, DELIVER_ANSWER));
		submit(run, launch, 'Status: done\n\n## Delivery\n');
		const result = okNext(run);

		assert.equal(leftover, false);
		assert.deepEqual(rolesOf(result.stdout), []);
	});

	test('should deliver again with no re-review when the change lies only in excluded review paths', () => {
		const excluded = 'apps/api/src/orders/notes/total.md';
		const { run } = delivered('done', {
			binding: (binding) => {
				binding.ci.review_excluded_paths = ['apps/api/src/orders/notes/**'];
			},
		});
		const { verification } = requestChange(run, excluded);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
	});

	test('should carry a second change to a third delivery when it follows the second done delivery', () => {
		const { run } = delivered('done');

		assertRoundToTheEnd(run, 1);
		assertRoundToTheEnd(run, 2);
	});

	for (const word of ['done', 'blocked']) {
		test(`should relaunch the deliverer of a stopped block when the answer after a ${word} delivery is Relaunch`, () => {
			const { run } = deliveredStopped(word);
			write(run.root, DELIVER_ANSWER, 'Relaunch\n');

			const result = okNext(run);

			assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
			assert.match(read(run.root, RESULT_FILE), /^Verdict: unapproved/m);
		});

		test(`should fix and relaunch the deliverer of a stopped block when a change follows a ${word} delivery`, () => {
			const { run } = deliveredStopped(word);
			const { launch, verification } = requestChange(run);
			verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');

			const result = okNext(run);

			assert.equal(launch.name, 'handback1');
			assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
			assert.match(read(run.root, RESULT_FILE), /^Verdict: unapproved/m);
		});
	}

	test('should stop with no launch when the deliverer of a stopped block leaves no report twice', () => {
		const { run } = changesRequested();
		write(run.root, FIX_LIST, OUT_OF_HAND);
		okNext(run);
		const { launch } = delivering({ run });
		submit(run, launch, 'Status: in progress\n');
		okNext(run);
		submit(run, launch, 'Status: in progress\n');

		const results = [okNext(run), okNext(run)];

		for (const result of results) {
			assert.match(result.stdout, /^Step: stopped — sub-agent failed again/m);
			assert.deepEqual(rolesOf(result.stdout), []);
		}
		assert.deepEqual(failedLines(run), [`failed ${launch.name}`]);
	});

	test('should record the approved end and rewrite the result when the doubt of a delivered block is answered', () => {
		const { run } = reviewed([]);
		write(run.root, '.agent-runs/entry_q1.md', '### Doubt: the tax\n');
		appendMetrics(run, 'doubt q1');
		const { launch } = delivering({ run });
		submit(run, launch, 'Status: done\n\n## Delivery\n');
		okNext(run);
		const closed = runState(['close:q1:answered'], { cwd: run.root, now: NOW });

		okNext(run);

		assert.equal(closed.code, 0, closed.stderr);
		assertApprovedResult(run);
	});

	test('should record the approved end and rewrite the result when a delivered stopped block is then approved', () => {
		const { run } = deliveredStopped();
		write(run.root, FIX_LIST, '- F1 apply the tax\n');
		const fix = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 2;\n');
		submit(run, fix, fixReport());
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());

		okNext(run);

		assertApprovedResult(run);
	});

	test('should list only the commit after approval in the result when the deliverer is relaunched', () => {
		const { run } = delivered('done');
		const { verification } = requestChange(run);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);
		writeSummary(run);

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
		assert.equal(
			read(run.root, RESULT_FILE).split('## Commits\n\n')[1],
			`- \`feat(orders): order total — fix after approval 1 (EVAL-1)\` — ${PRODUCTION} (review line)\n`,
		);
	});

	test('should verify the change when the end check run was recorded without its mark', () => {
		const { run } = reviewed([]);
		write(run.root, PRODUCTION, 'export const total = 3;\n');
		writeSummary(run);
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'deliverer'), 'Status: done\n\n## Delivery\n');
		okNext(run);
		const unmarked = metricsOf(run).filter((line) => line !== 'accept end_run2');
		write(run.root, '.agent-runs/metrics_none.md', `${unmarked.join('\n')}\n`);

		const { verification } = requestChange(run);

		assert.deepEqual(launchNamesOf(verification), ['verify_run3_backend']);
	});

	function failChange(run) {
		const { verification } = requestChange(run);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'FAIL');
		const retry = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 4;\n');
		submit(run, retry, fixReport());
		verifyReport(run, launchOf(okNext(run), 'verify-runner'), 'FAIL');
		return okNext(run);
	}

	function exhaustDeveloper(run) {
		write(run.root, DELIVER_ANSWER, '- apply the tax\n');
		const launch = launchOf(okNext(run), 'developer');
		submit(run, launch, cycleReport({ status: 'in progress' }));
		okNext(run);
		submit(run, launch, cycleReport({ status: 'in progress' }));
		return okNext(run);
	}

	for (const [block, arrange] of [
		['a stopped', deliveredStopped],
		['an approved', delivered],
	]) {
		for (const [failure, fail] of [
			['its verification fails again', failChange],
			['its developer leaves no report twice', exhaustDeveloper],
		]) {
			test(`should deliver ${block} block as unapproved when a change is requested and ${failure}`, () => {
				const { run } = arrange();

				const result = fail(run);

				assert.deepEqual(launchNamesOf(result), ['deliver-r2']);
				assert.match(read(run.root, RESULT_FILE), /^Verdict: unapproved — (verification run|sub-agent failed again)/m);
				submit(run, launchOf(result, 'deliverer'), 'Status: done\n\n## Delivery\n');
				assert.match(okNext(run).stdout, /^Step: done — /m);
			});
		}
	}

	test('should stop with no launch when the deliverer of a failed change leaves no report twice', () => {
		const { run } = deliveredStopped();
		const launch = launchOf(failChange(run), 'deliverer');
		submit(run, launch, 'Status: in progress\n');
		okNext(run);
		submit(run, launch, 'Status: in progress\n');

		const results = [okNext(run), okNext(run)];

		for (const result of results) {
			assert.match(result.stdout, /^Step: stopped — sub-agent failed again/m);
			assert.deepEqual(rolesOf(result.stdout), []);
		}
	});

	test('should verify the continued fix round with a run of its own when a change was delivered before it', () => {
		const { run } = deliveredStopped();
		const { verification } = requestChange(run);
		verifyReport(run, launchOf(verification, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'deliverer'), 'Status: done\n\n## Delivery\n');
		okNext(run);
		write(run.root, FIX_LIST, '- F1 apply the tax\n');
		const fix = launchOf(okNext(run), 'developer');
		write(run.root, PRODUCTION, 'export const total = 3;\n');
		submit(run, fix, fixReport());

		const continued = okNext(run);
		assert.deepEqual(launchNamesOf(continued), ['verify_run3_backend']);
		verifyReport(run, launchOf(continued, 'verify-runner'), 'PASS');
		submit(run, launchOf(okNext(run), 'reviewer'), reviewReport());
		okNext(run);

		assert.equal(launchesRecorded(run, /^launch verify_run/).length, 3);
	});

	test('should deliver the stopped block when the review does not converge', () => {
		const { run } = changesRequested();
		write(run.root, '.agent-runs/fixlist_r1.md', OUT_OF_HAND);
		okNext(run);
		writeSummary(run);

		const result = okNext(run);

		assert.deepEqual(launchNamesOf(result), ['deliver']);
	});
});
