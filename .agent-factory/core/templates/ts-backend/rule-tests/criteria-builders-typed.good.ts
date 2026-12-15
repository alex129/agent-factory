import { Criteria, FilterBuilder } from 'query-criteria';

interface OrderProps {
	status: string;
}

export function pendingOrders() {
	return Criteria.withFilters<OrderProps>(FilterBuilder.create<OrderProps>().equals('status', 'PENDING').build());
}
