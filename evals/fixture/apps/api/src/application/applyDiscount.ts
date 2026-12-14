export function applyDiscount(priceCents: number, percent: number): number {
	return Math.floor((priceCents * (100 - percent)) / 100);
}
