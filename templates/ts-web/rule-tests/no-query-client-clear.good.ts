type QueryClient = { removeQueries(filters: { queryKey: string[] }): void };

const orderKeys = { all: ['orders'] };

export function resetCache(queryClient: QueryClient): void {
	queryClient.removeQueries({ queryKey: orderKeys.all });
}
