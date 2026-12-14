export function formatPrice(priceCents: number): string {
	const units = Math.floor(priceCents / 100);
	const cents = priceCents % 100;
	return `${units}.${cents}`;
}
