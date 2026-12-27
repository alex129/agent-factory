export const SERVER_ERROR = /HTTP 5\d\d/;

export const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
