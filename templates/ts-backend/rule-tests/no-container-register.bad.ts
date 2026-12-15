import type { DIContainer } from 'named-di';

class CreateOrder {}

export function registerOrders(container: DIContainer): void {
	container.register(CreateOrder, []);
}
