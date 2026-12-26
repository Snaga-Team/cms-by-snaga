# Hero

A title, a text, buttons and a picture: `/example-hero`. A Section with a Heading, a Paragraph and Buttons does the same without code. A component is worth it when the hero must look the same everywhere and people should only fill it in.

## 1. Component

[Hero.svelte](src/lib/components/Hero.svelte). The picture is ready for `<img>`, and `sizes` is up to you:

```svelte
<h1 class={styles.title}>{title}</h1>
{#if slots.includes('actions')}<div class="actions">{@render slot('actions')}</div>{/if}
{#if image}<img {...image} sizes="(min-width: 46rem) 44rem, 100vw" fetchpriority="high" />{/if}
```

## 2. Registration

[snaga.config.ts](snaga.config.ts):

```ts
hero: {
	fields: [
		{ handle: 'title', type: 'text', required: true },
		{ handle: 'text', type: 'textarea' },
		{ handle: 'image', type: 'assets', container: 'images', max: 1 },
	],
	slots: { actions: { accepts: ['button', 'link'], max: 2 } },
	styles: { root: 'Root', title: 'Title' },
},
```

## 3. Composition

`const components = { hero: Hero };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>).

## 4. YAML

[example-hero.en.yaml](content/pages/example-hero.en.yaml). The title comes from the page, so it is written once:

```yaml
template: landing
editor:
  - id: hero
    component: hero
    props:
      image:
        - asset: e8a1c04d7b21
    bind:
      title:
        entry: title
    slots:
      actions:
        - id: hero-about
          component: button
```

## 5. Check

`pnpm cms validate`, then open `/example-hero`: one `h1`, two buttons, a picture.

## Traps

- The template `page` prints the title as `h1`, and so does `+page.svelte` without a template. With the hero there would be two. So the page takes [templates/landing](templates/landing/default.yaml), which has only `body`.
- `max: 1` gives one picture. Without it the prop is a list.
- `asset` is the `id` from the file next to the picture, not its name.
