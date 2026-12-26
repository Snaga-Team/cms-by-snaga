# Components

How to make a Svelte component available in the visual editor: its description in `snaga.config.ts`, the props it gets, and its use in YAML.

## Two places

1. **`components` in `snaga.config.ts`**: fields, slots and parts to style. This is what the editor shows.
2. **`components` of `<Composition>`** in the route: handle → Svelte component. This is what the site renders.

In one place only, it does not work. Described but not passed: visitors see nothing, and the editor says `… is no longer registered. Its data is retained.`

## Complete example

```ts
// snaga.config.ts
export default defineConfig({
	name: 'My site',
	sites: [{ locale: 'en', prefix: '' }],
	components: {
		callout: {
			label: 'Callout',
			description: 'A short note that must be noticed. For ordinary text use a paragraph.',
			fields: [
				{ handle: 'title', type: 'text', required: true, default: 'Good to know' },
				{
					handle: 'tone',
					type: 'select',
					options: [
						{ value: 'info', label: 'Info' },
						{ value: 'warning', label: 'Warning' },
					],
					default: 'info',
				},
				{ handle: 'link', type: 'link' },
			],
			slots: {
				children: {
					label: 'Text',
					accepts: ['paragraph', 'rich_text', 'list'],
					defaults: [{ component: 'paragraph', props: { text: 'The note.' } }],
				},
				icon: { accepts: ['icon', 'svg'], max: 1 },
			},
			styles: { root: 'Root', title: 'Title' },
			examples: [{ label: 'Warning', props: { title: 'Read this first', tone: 'warning' } }],
		},
	},
});
```

```svelte
<!-- src/lib/components/Callout.svelte -->
<script lang="ts">
	import type { SiteLink } from '@snaga/cms/server';
	import type { Snippet } from 'svelte';

	interface Props {
		title?: string;
		tone?: string;
		link?: SiteLink;
		children: Snippet;
		slot: Snippet<[string]>;
		slots: string[];
		styles: { root?: string; title?: string };
	}
	let { title, tone = 'info', link, children, slot, slots, styles }: Props = $props();
</script>

<aside class={['callout', tone, styles.root]}>
	{#if slots.includes('icon')}{@render slot('icon')}{/if}
	<strong class={styles.title}>{title}</strong>
	{@render children()}
	{#if link}
		<a href={link.href} target={link.target} rel={link.rel}>{link.label}</a>
	{/if}
</aside>
```

```svelte
<!-- src/routes/(site)/[...path]/+page.svelte -->
<script lang="ts">
	import { Composition, Metadata } from '@snaga/cms/site';
	import Callout from '#lib/components/Callout.svelte';

	let { data } = $props();
	const components = { callout: Callout };
</script>

<Metadata value={data.metadata} />
<Composition value={data.layout ?? data.body} {components} />
```

```yaml
# In a visual_editor field
- id: note
  component: callout
  props:
    title: Good to know
    link:
      - url: https://example.com
        label: Example
  slots:
    children:
      - id: note-text
        component: paragraph
        props:
          text: The note.
```

If several routes render compositions, keep the map in one file, such as `src/lib/components/index.ts`.

## Keys of a component

The handle has small letters, digits and `_`, and starts with a letter. Unknown keys are an error. All keys are optional.

| Key | What it is |
| --- | --- |
| `label` | Name in the editor |
| `description` | What it is for and when to take another one. Shown in the catalogue |
| `icon` | Code of an SVG: `import icon from './icon.svg?raw'` |
| `fields` | Its props: the same settings as in a blueprint, see [fields](fields.md) |
| `slots` | Places for other elements |
| `styles` | Parts that designers can style: `{ root: 'Root' }` |
| `parents` | It can be only inside these components: `['accordion']` |
| `examples` | Examples for the catalogue: `{ label, props, slots }` |

### `fields`

A field type of a blueprint works here, with these exceptions:

- `visual_editor` does not: `cannot be a Visual Editor. Use a slot instead`.
- A fieldset does not: `cannot take a fieldset. Write its fields here`.
- `unique` does not: `only a field of an entry can be “unique”`.
- `children`, `slot`, `slots`, `styles` and `editing` are taken: `the handle “x” is kept by the CMS`.
- `localizable: false` is for a whole prop, not for a field inside a group.

`default` is written to the file when the element is added in the editor. It does not reach elements written by hand or added before, so give the default in Svelte too: `tone = 'info'`.

### `slots`

| Key | What it is |
| --- | --- |
| `label` | Name in the editor |
| `accepts` | Handles that fit. Without it, any |
| `min`, `max` | How many elements |
| `required` | The same as `min: 1` |
| `reorder`, `remove` | `false` forbids it in the editor. Both `true` by default |
| `defaults` | Elements to start with, **without** `id` |

A component must not contain itself through `defaults`: `The component contains itself: a → b → a`.

Parent and child parts, such as an accordion and its items: `accepts: ['accordion_item']` in the slot of the parent and `parents: ['accordion']` in the child.

## Props that arrive

Values are ready to show. An empty one is not passed at all, so **make every prop optional**.

| Field | Prop |
| --- | --- |
| `text`, `textarea`, `number`, `toggle`, `select`, `date`, `color` | The value as it is |
| `rich_text` | Safe HTML: `{@html content}` |
| `assets` with `max: 1` | One `SiteImage` or `SiteFile` |
| `assets` | A list of them |
| `link` | `SiteLink`: `href`, `label`, `target`, `rel`. Nothing if the target is not live |
| `entries` | `SiteEntry[]` |
| `taxonomy` | `SiteTerm[]` |
| `users` | `{ name }[]` |
| `forms` with `max: 1` | One `SiteForm`, for `<Form>` |
| `menu` | `SiteMenu` |
| `group` | An object |
| `repeater` | A list of objects |

The types are in [server-api](server-api.md#types). These come as well:

| Prop | What it is |
| --- | --- |
| `children` | Snippet of the main slot: `{@render children()}` |
| `slot` | Snippet of any slot by its name: `{@render slot('icon')}` |
| `slots` | Names of the slots that have something in them |
| `styles` | Class names of the parts |
| `editing` | `true` in the editor. Show what is hidden, such as closed panels |

## Rules for the editor

- Put `class={styles.root}` on the outer element, and every other part on its own. Without it styles set in the editor do nothing.
- Render every slot you described, or its elements cannot be seen.
- No attributes are needed: `<Composition>` marks the elements itself. `data-snaga-field` is only for markup of the route outside `<Composition>`.
- Do not fetch data in the component. It gets everything in props.
- An error in one component does not break the rest of the page.

## Changing a built-in element

Do not describe it in the config: `Component “button” is built in. To change how it looks, give your own to <Composition>`. Pass a component under its handle: `const components = { button: MyButton }`. It gets the same props, see [compositions](compositions.md#built-in-elements). `body`, `shared_section` and `page_body` cannot be replaced.

## Catalogue

`/admin/components` shows every component with `description` and `examples`, rendered by the page route of the site. So the route must use `findLiveEntry`, `findLayout` and `findComposition` in the usual way. Values changed there are not saved.

## A larger example

A table with rows and a note. A translation takes over a repeater as a whole, so every row is written again in each language. When texts are translated one by one or the rows have a rich layout, make the row a component of its own in a slot, as in [accordion](../examples/accordion/README.md).

```ts
pricing_table: {
	label: 'Pricing table',
	fields: [
		{ handle: 'caption', type: 'text' },
		{
			handle: 'plans',
			type: 'repeater',
			max: 4,
			fields: [
				{ handle: 'name', type: 'text' },
				{ handle: 'price', type: 'text' },
			],
		},
	],
	slots: { note: { accepts: ['paragraph', 'text', 'link'], max: 1 } },
	styles: { root: 'Root', price: 'Price' },
},
```

```yaml
- id: prices
  component: pricing_table
  props:
    caption: Studio plans
    plans:
      - { name: Start, price: €900 }
      - { name: Growth, price: €2400 }
  slots:
    note:
      - id: vat
        component: paragraph
        props: { text: Prices without VAT. }
```

More: [examples](../examples).
