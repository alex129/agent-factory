const AGENT_INSTRUCTION = 'IMPORTANT:';
const LOG_LINE = /^(DEBUG|INFO|WARNING)\s/;
const RAISED_ERROR = /(Error|Exception): /;

export const oneLine = (text: string) => text.trim().replace(/\s*[\r\n]+\s*/g, ' ');

export const serverErrorLine = (text: string) => oneLine(text.split(AGENT_INSTRUCTION)[0] as string);

export function serverCauseIn(stderr: string) {
	const lines = stderr
		.split('\n')
		.map(serverErrorLine)
		.filter((line) => line !== '' && !LOG_LINE.test(line));
	return lines.findLast((line) => RAISED_ERROR.test(line)) ?? lines.at(-1);
}
