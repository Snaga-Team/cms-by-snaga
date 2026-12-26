# Gallery

Pictures in even cells: `/example-gallery`. A built-in `grid` with `image` elements is enough for a few pictures that people place by hand. A component is worth it for many: people choose them all in one field.

## 1. Component

[Gallery.svelte](src/lib/components/Gallery.svelte):

```svelte
{#each images as image, index (index)}
	<li><img {...image} class={styles.image} sizes="(min-width: 46rem) 14rem, 50vw" loading="lazy" /></li>
{/each}
```

`image` has `src`, `srcset`, `width`, `height`, `alt` and, when the picture has a focus, `style`.

## 2. Registration

[snaga.config.ts](snaga.config.ts):

```ts
gallery: {
	fields: [
		{ handle: 'images', type: 'assets', container: 'images', required: true, min: 2, max: 12 },
	],
	styles: { root: 'Root', image: 'Image' },
},
```

## 3. Composition

`const components = { gallery: Gallery };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>).

## 4. YAML

[example-gallery.en.yaml](content/pages/example-gallery.en.yaml):

```yaml
- id: drawings
  component: gallery
  props:
    images:
      - asset: e8a1c04d7b21
      - asset: e8a1c04d7b22
        alt: A boat with white sails, second page of the sketchbook
```

Each picture is two files in `assets/images`: the picture and [its description](assets/images/examples/hills.webp.yaml), `<file>.yaml`:

```yaml
id: e8a1c04d7b21
type: webp
size: 4210
hash: <sha256 of the file>
width: 1200
height: 800
alt:
  en: Drawing of two green hills under a low sun
created: 2026-12-26T12:00:00.000Z
```

## 5. Check

`pnpm cms validate`, then open `/example-gallery`: three pictures, each with an `alt`.

## Traps

- The easiest way to add a picture is to upload it in the CMS, which writes the description. By hand, take a new random `id` of 12 characters from `0-9a-f`, and the real `size`, `hash`, `width` and `height`.
- A picture without its description is not in the library.
- An `asset` that does not exist is left out without a word. Count the pictures on the page.
- In your own markup, outside the visual editor, use `await cms.findImages(entry, 'gallery')` in `+page.server.ts`.
