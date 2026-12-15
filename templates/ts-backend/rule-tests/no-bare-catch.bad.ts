export function run(action: () => void): boolean {
	try {
		action();
		return true;
	} catch {
		return false;
	}
}
