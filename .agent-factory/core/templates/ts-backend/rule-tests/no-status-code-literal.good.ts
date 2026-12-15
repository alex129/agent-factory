import { StatusCodes } from 'http-status-codes';

type Reply = { code(status: number): Reply; send(): void };

export function notFound(reply: Reply): void {
	reply.code(StatusCodes.NOT_FOUND).send();
}
