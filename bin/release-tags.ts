export function remoteOf(url: string) {
	return url.replace(/^git\+/, '');
}

export function releaseTagIn(refs: string) {
	return refs
		.split('\n')
		.map((line) => line.match(/refs\/tags\/(v\d+\.\d+\.\d+)$/)?.[1])
		.find(Boolean);
}
