import { Criteria, FilterBuilder } from 'query-criteria';

export function pendingOrders() {
	return Criteria.withFilters(FilterBuilder.create().equals('status', 'PENDING').build());
}
