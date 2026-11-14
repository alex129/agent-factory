import { loadRepositoryBinding } from './project-binding.mjs';

export function budgetThreshold(budget, size) {
	const threshold = typeof size === 'string' ? budget?.[size] : undefined;
	return Number.isFinite(threshold) ? threshold : null;
}

export function isOverBudget(size, dollars, budget) {
	const threshold = budgetThreshold(budget, size);
	return threshold !== null && Number.isFinite(dollars) && dollars > threshold;
}

export function repositoryCostBudget() {
	try {
		return loadRepositoryBinding().telemetry.cost_budget;
	} catch {
		return null;
	}
}
