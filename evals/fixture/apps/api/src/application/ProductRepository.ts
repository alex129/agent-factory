import type { Product } from '@fixture/shared/domain/product/Product';

export interface ProductRepository {
	list(): Product[];
	get(id: string): Product | undefined;
	save(product: Product): void;
}
