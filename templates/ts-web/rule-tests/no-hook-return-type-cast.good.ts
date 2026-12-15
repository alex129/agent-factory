type OrdersState = { data: number };

function buildOrdersState(): OrdersState {
	return { data: 1 };
}

export const mocked = buildOrdersState();
