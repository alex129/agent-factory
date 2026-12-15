export class OrderFormatter {
	private constructor() {}

	static format(id: string): string {
		return `order-${id}`;
	}
}
