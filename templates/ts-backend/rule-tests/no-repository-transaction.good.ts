type Client = { order: { create(data: unknown): Promise<void> } };

export async function saveOrder(client: Client): Promise<void> {
	await client.order.create({});
}
