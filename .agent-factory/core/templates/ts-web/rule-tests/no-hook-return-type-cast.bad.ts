function useOrders() {
	return { data: 1 };
}

export const mocked = { data: 1 } as ReturnType<typeof useOrders>;
