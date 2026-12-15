export function orderDetailOptions(id: string | null) {
	return { enabled: id !== null };
}
