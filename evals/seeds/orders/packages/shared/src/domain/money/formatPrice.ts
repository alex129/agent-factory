export function formatPrice(priceCents: number): string {
	const units = Math.floor(priceCents / 100);
	const cents = String(priceCents % 100).padStart(2, '0');
	return `${units}.${cents}`;
}
