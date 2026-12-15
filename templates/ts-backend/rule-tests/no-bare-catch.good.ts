export class OrderNotFoundError extends Error {}

export function run(action: () => void): boolean {
	try {
		action();
		return true;
	} catch (error) {
		if (error instanceof OrderNotFoundError) {
			return false;
		}
		throw error;
	}
}
