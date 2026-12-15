type Client = { $transaction(operations: unknown[]): Promise<void> };

export async function saveOrders(client: Client): Promise<void> {
	await client.$transaction([]);
}
