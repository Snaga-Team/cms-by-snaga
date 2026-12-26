# Product page

One template for all products: `/products/desk-lamp`, `/products/oak-stool`, `/de/products/schreibtischlampe`, and a list on `/example-products`. No new route in `src/routes`: `[...path]` shows every address of the CMS.

## The collection

[collections/products.yaml](collections/products.yaml) gives the address and the template:

```yaml
title: Products
blueprint: product
route: /products/{slug}
template: product
```

[The blueprint](blueprints/collections/products/product.yaml) has the fields, and `content/products/<key>.<locale>.yaml` is one product. `localizable: false` keeps the price and the picture in the original only.

## 1. Component

The built-in elements show everything but money. [Price.svelte](src/lib/components/Price.svelte):

```svelte
const format = $derived(
	new Intl.NumberFormat(page.data.locale, { style: 'currency', currency: 'EUR' }),
);
```

## 2. Registration

[snaga.config.ts](snaga.config.ts):

```ts
price: {
	fields: [{ handle: 'amount', type: 'number', min: 0, required: true }],
	styles: { root: 'Root' },
},
```

## 3. Composition

`const components = { price: Price };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>).

## 4. YAML

[templates/product/default.yaml](templates/product/default.yaml) takes values from the product with `entry`. `body` is the place for the elements of the product itself, its field `editor`:

```yaml
- id: price
  component: price
  bind:
    amount:
      entry: price
- id: body
  component: body
```

In [the list](content/pages/example-products.en.yaml) the same values come with `item`.

## 5. Check

`pnpm cms validate` and `pnpm cms routes`, then open the addresses above. `/de/products/oak-stool` answers 404: the stool has no German file.

## Own markup instead of a template

Leave `template` out of the collection. Then `data.layout` is undefined, and the `{:else}` of `+page.svelte` shows the entry. Load its fields in `+page.server.ts`: `await cms.findImages(entry, 'image')`, `cms.richText(entry, 'details')`.

## Traps

- A template in a collection that does not exist is no error: the page falls back to the markup of `+page.svelte`.
- A binding needs the same type of field, only text also takes a number. Rows of a `repeater` cannot be bound: use `rich_text`, as `details` here, or own markup.
- `slug` is translated, the part `/products/` is not.
- `template.yaml` in a template names it, the layout is in `default.yaml`.
