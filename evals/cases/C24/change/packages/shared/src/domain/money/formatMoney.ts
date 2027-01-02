import type { Order } from '../order/Order';
import { formatPrice } from './formatPrice';

export function formatMoney(cents: number, currency: Order['currency']): string {
	return `${formatPrice(cents)} ${currency}`;
}
