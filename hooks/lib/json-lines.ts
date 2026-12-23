export type JsonRecord = Record<string, unknown>;

export function parseJsonLines(text: string): JsonRecord[] {
	return text.split('\n').flatMap((line) => {
		try {
			const record: unknown = JSON.parse(line);
			return record !== null && typeof record === 'object' ? [record as JsonRecord] : [];
		} catch {
			return [];
		}
	});
}
