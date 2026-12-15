type QueryClient = { clear(): void };

export function resetCache(queryClient: QueryClient): void {
	queryClient.clear();
}
