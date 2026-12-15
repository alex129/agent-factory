export class OrderAlreadyShippedError extends Error {}

export function cancelOrder(status: string): void {
	if (status === 'SHIPPED') {
		throw new OrderAlreadyShippedError();
	}
}
