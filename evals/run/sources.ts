export function selectGenericSources(fileList: string[], published: string[]) {
	const included = ['package.json', ...published];
	return fileList.filter(
		(file) => !file.endsWith('.test.mjs') && included.some((path) => file === path || (path.endsWith('/') && file.startsWith(path))),
	);
}
