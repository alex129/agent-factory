import type { DIContainer } from 'named-di';

class CreateOrder {}

const UseCaseNames = { CreateOrder: 'CreateOrder' } as const;

export function registerOrders(container: DIContainer): void {
	container.registerByName(UseCaseNames.CreateOrder, CreateOrder, []);
}
