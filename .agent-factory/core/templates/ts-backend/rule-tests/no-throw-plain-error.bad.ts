export function cancelOrder(status: string): void {
	if (status === 'SHIPPED') {
		throw new Error('order already shipped');
	}
}
