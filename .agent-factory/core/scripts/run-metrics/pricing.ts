import { contextSize, groupsBy } from './buckets.ts';
import { modelOf, roleModelGroupsOf, roleOf } from './events.ts';
import { numberOrZero } from './format.ts';
import type { Bucket, CollectedRun, LongContextRates, ModelPrice, PriceTable, Rates, RunCosts, TotalCost, UsageEvent } from './types.ts';

const TOKENS_PER_PRICE_UNIT = 1_000_000;
const COST_PRICE_FIELDS = { input: 'input', output: 'output', cacheRead: 'cacheRead', cacheCreation: 'cacheWrite' } as const;

interface PricedModel {
	events: UsageEvent[];
	price: ModelPrice | null;
}

function hasEveryRate(rates: Partial<Rates> | undefined) {
	return Object.values(COST_PRICE_FIELDS).every((field) => Number.isFinite(rates?.[field]));
}

export function priceOf(model: string, prices: PriceTable | null | undefined) {
	const [prefix] = Object.keys(prices?.models ?? {})
		.filter((candidate) => model.startsWith(candidate))
		.sort((left, right) => right.length - left.length);
	if (prefix === undefined) return null;
	const price = prices?.models?.[prefix];
	return price !== undefined && hasEveryRate(price) ? price : null;
}

function isLongContextTier(tier: LongContextRates | undefined): tier is LongContextRates {
	return hasEveryRate(tier) && Number.isFinite(tier?.threshold);
}

function requestRates(event: UsageEvent, price: ModelPrice): Rates {
	const tier = price.longContext;
	return isLongContextTier(tier) && contextSize(event) > tier.threshold ? tier : price;
}

export function bucketCost(bucket: object, price: Rates) {
	const counts = bucket as Partial<Bucket>;
	return Object.entries(COST_PRICE_FIELDS).reduce(
		(sum, [tokenField, priceField]) =>
			sum + (numberOrZero(counts[tokenField as keyof typeof COST_PRICE_FIELDS]) * price[priceField]) / TOKENS_PER_PRICE_UNIT,
		0,
	);
}

function requestsCost(events: UsageEvent[], price: ModelPrice) {
	return events.reduce((sum, event) => sum + bucketCost(event, requestRates(event, price)), 0);
}

function pricedModelsOf(events: UsageEvent[], prices: PriceTable | null): PricedModel[] {
	return [...groupsBy(events, modelOf)].map(([model, modelEvents]) => ({ events: modelEvents, price: priceOf(model, prices) }));
}

function isPriced(model: PricedModel): model is PricedModel & { price: ModelPrice } {
	return model.price !== null;
}

function dollarsOf(pricedModels: (PricedModel & { price: ModelPrice })[]) {
	return pricedModels.reduce((sum, { events, price }) => sum + requestsCost(events, price), 0);
}

function rowCost(events: UsageEvent[], prices: PriceTable | null) {
	const models = pricedModelsOf(events, prices);
	return models.every(isPriced) ? dollarsOf(models) : null;
}

function totalCost(events: UsageEvent[], prices: PriceTable | null): TotalCost {
	const models = pricedModelsOf(events, prices);
	const priced = models.filter(isPriced);
	return { dollars: priced.length === 0 ? null : dollarsOf(priced), partial: priced.length < models.length };
}

function rowCostsBy(events: UsageEvent[], labelOf: (event: UsageEvent) => string, prices: PriceTable | null) {
	return Object.fromEntries([...groupsBy(events, labelOf)].map(([label, group]) => [label, rowCost(group, prices)]));
}

export function costsOfRun(run: CollectedRun, prices: PriceTable | null): RunCosts | null {
	if (run.unmeasuredReason !== null) return null;
	const { runEvents, agentTypes } = run;
	return {
		byRole: rowCostsBy(runEvents, (event) => roleOf(event, agentTypes), prices),
		byRoleModel: roleModelGroupsOf(runEvents, agentTypes).map(({ events }) => rowCost(events, prices)),
		total: totalCost(runEvents, prices),
	};
}
