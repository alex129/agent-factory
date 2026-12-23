export type Payload = { cwd?: string; tool_input?: Record<string, unknown>; [name: string]: unknown };

export const parsePayload = (input: string): Payload => (input.trim() === '' ? {} : JSON.parse(input));

export function lenientPayload(input: string): Payload {
	try {
		return parsePayload(input);
	} catch {
		return {};
	}
}

export function valueAt(payload: unknown, ...path: string[]): unknown {
	let current = payload;
	for (const name of path) {
		if (current === null || current === undefined) return undefined;
		if (typeof current !== 'object' || Array.isArray(current)) throw new TypeError(`the payload has no object to read ${name} from`);
		current = (current as Record<string, unknown>)[name];
	}
	return current;
}

export function textOf(value: unknown): string {
	if (value === undefined || value === null || value === false) return '';
	return (typeof value === 'string' ? value : JSON.stringify(value)).replace(/\n+$/, '');
}

export function lenientText(payload: unknown, ...path: string[]): string {
	try {
		return textOf(valueAt(payload, ...path));
	} catch {
		return '';
	}
}
