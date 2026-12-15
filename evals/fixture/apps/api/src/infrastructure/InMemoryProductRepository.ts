import type { Product } from '@fixture/shared/domain/product/Product';
import type { ProductRepository } from '../application/ProductRepository';

export class InMemoryProductRepository implements ProductRepository {
	private readonly products = new Map<string, Product>();

	constructor(initial: Product[] = []) {
		for (const product of initial) this.products.set(product.id, product);
	}

	list(): Product[] {
		return [...this.products.values()];
	}

	get(id: string): Product | undefined {
		return this.products.get(id);
	}

	save(product: Product): void {
		this.products.set(product.id, product);
	}
}
