# Card

A `link_block` with a picture, a heading and a paragraph is a card without code. It is the last one on `/example-card`:

```yaml
- id: simple
  component: link_block
  props:
    link:
      - entry: blog/second-post
  slots:
    children:
      - id: simple-title
        component: heading
```

A component is worth it when all cards must look the same, or when the whole card should be pressed while a screen reader reads only the title as the link.

## 1. Component

[Card.svelte](src/lib/components/Card.svelte):

```svelte
{#if image}<img {...image} sizes="(min-width: 46rem) 22rem, 100vw" loading="lazy" />{/if}
<svelte:element this={`h${level}`}>
	{#if link}<a href={link.href}>{title}</a>{:else}{title}{/if}
</svelte:element>
```

## 2. Registration

[snaga.config.ts](snaga.config.ts):

```ts
card: {
	fields: [
		{ handle: 'title', type: 'text', required: true },
		{ handle: 'text', type: 'textarea', max_length: 200 },
		{ handle: 'image', type: 'assets', container: 'images', max: 1 },
		{ handle: 'link', type: 'link' },
		{ handle: 'level', type: 'select', options: [/* 2, 3 */], default: '2' },
	],
	styles: { root: 'Root', title: 'Title' },
},
```

## 3. Composition

`const components = { card: Card };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>).

## 4. YAML

[example-card.en.yaml](content/pages/example-card.en.yaml). The cards stand in the built-in `grid`:

```yaml
- id: card-about
  component: card
  props:
    title: About the workshop
    image:
      - asset: e8a1c04d7b21
    link:
      - entry: pages/about
    level: "2"
```

## 5. Check

`pnpm cms validate`, then open `/example-card` and press a card outside its title.

## Traps

- No links or buttons inside a `link_block`: a link in a link is not HTML.
- The alternative text comes from the file of the picture. `alt` next to `asset` replaces it in this place.
- `level` follows the heading above the cards, not the size of the text.
- A link to an entry that does not exist gives a card without a link, and `validate` may say nothing. Look at the page.
