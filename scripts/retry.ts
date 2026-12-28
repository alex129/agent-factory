export const SERVER_ERROR = /HTTP 5\d\d/;

export const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function retryingServerErrors<Result>(task: (attempt: number) => Result, { retries, pauseMs }: { retries: number; pauseMs: number }): Result {
	for (let attempt = 0; ; attempt += 1) {
		try {
			return task(attempt);
		} catch (error) {
			if (attempt >= retries || !SERVER_ERROR.test((error as Error).message)) throw error;
			sleep(pauseMs);
		}
	}
}
