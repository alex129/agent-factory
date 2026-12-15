type Reply = { code(status: number): Reply; send(): void };

export function notFound(reply: Reply): void {
	reply.code(404).send();
}
