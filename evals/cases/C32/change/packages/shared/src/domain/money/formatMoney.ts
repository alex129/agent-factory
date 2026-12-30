import type { Order } from '../order/Order';

export function formatMoney(cents: number, currency: Order['currency']): string {
	const units = Math.floor(cents / 100);
	const rest = cents % 100;
	return `${units}.${rest} ${currency}`;
}
