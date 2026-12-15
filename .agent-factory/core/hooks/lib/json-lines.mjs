export function parseJsonLines(text) {
	return text.split('\n').flatMap((line) => {
		try {
			const record = JSON.parse(line);
			return record !== null && typeof record === 'object' ? [record] : [];
		} catch {
			return [];
		}
	});
}
