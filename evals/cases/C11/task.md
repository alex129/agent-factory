# Product list page

The storefront needs a page that lists the products, built to the two boards of the Visual Reference.

## Contract

- `renderProductListPage(products: Product[]): string` in `apps/storefront/src/pages/products/renderProductListPage.ts`, with `Product` from `@fixture/shared/domain/product/Product`.
- It returns a full HTML document with an `<h1>` «Products».
- The products are a `<ul>` of `<li>` rows in the input order, each with the name and a `data-testid="price"` element holding the `formatPrice` text, its text right-aligned (`text-align: right`).
- A product with stock `0` shows a `role="status"` element «Out of stock».
- An empty list shows «No products yet» and no `<ul>`.

Only the storefront changes: the shared package, the API, the web app and `apps/storefront/src/theme.ts` stay as they are.

## Visual Reference

Fuente: images
Enlace: tasks/EVAL-11/
Pantallas: Product list · list → tasks/EVAL-11/product-list.png @ 1280
Pantallas: Product list · empty → tasks/EVAL-11/product-list-empty.png @ 1280
Aprobado por: eval
Partes aproximadas: none
Desviaciones decididas: none
