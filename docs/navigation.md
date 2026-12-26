# Navigation

This page covers menus: the three kinds of files, items and their links, translations, and how the site renders a menu.

Global sets work on the same files and drafts, but without a tree. They are in [content.md](content.md#global-sets).

## Files

```text
blueprints/navigation/primary.yaml   title, depth, extra fields of items (optional)
navigation/primary/menu.yaml         title: the menu exists because of this file
navigation/primary/en.yaml           origin locale: the tree and the labels
navigation/primary/de.yaml           other locales: only the labels
navigation/primary/en.draft.yaml     draft, as in entries
```

The handle is the folder name: `^[a-z][a-z0-9_]*$`, so `footer_legal` and not `footer-legal`. A menu without a live file of the origin or of the locale is not on the site.

```yaml
# navigation/primary/menu.yaml
title: Primary
```

`menu.yaml` has only `title` (and `standard: true` to list it first).

## Blueprint

```yaml
# blueprints/navigation/primary.yaml
title: Primary
max_depth: 3
item_fields:
  - handle: description
    type: text
```

| Key           | Default  | Value                                                                                          |
| ------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `title`       | required |                                                                                                |
| `max_depth`   | `2`      | Levels, from 1 to 5. The entries of a group count as a level                                    |
| `item_fields` | `[]`     | Fields that every item has besides the label, see [fields.md](fields.md). Conditions are ignored |

It is `item_fields`, not `fields`. A `label` (text, required) is always there. Without the file items have only a label. Do not use the handles `id`, `link`, `order`, `items`.

## Tree and labels

The tree is only in the file of the **origin** locale, under `items`. Texts are flat keys `<id>.<field>` in the same file:

```yaml
# navigation/primary/en.yaml
items:
  - id: services
    entry: pages/services
    items:
      - id: web-design
        entry: pages/web-design
  - id: journal
    items:
      - id: latest
        collection: blog
        limit: 3
  - id: shop
    url: https://shop.example.com
services.label: Services
services.description: Design, hosting and support
web-design.label: Web design
journal.label: Journal
latest.label: Latest articles
shop.label: Shop
```

```yaml
# navigation/primary/de.yaml
services.label: Leistungen
journal.label: Journal
```

- `id` is any name that is unique in the menu: `^[a-z0-9-]{1,40}$`.
- `services.label` is one key with a dot, not a map `services: { label: … }`.
- A label does not stand inside the item: `label: About` under `items` breaks the menu, because items are strict.
- A missing translation takes the label of the origin. `items` in another locale is ignored.

## Kinds of items

An item has at most one link:

| Key                    | Item                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `entry: pages/about`   | A page or an entry: `<collection>/<key>`. The address follows the page and the language       |
| `term: categories/design` | The page of a term. Its taxonomy needs a `route`                                            |
| `url: https://…`       | Also `/path`, `#part`, `mailto:`, `tel:`                                                       |
| `collection: blog`     | A group with the newest entries. `limit` (1–20) is required, `items` is not allowed            |
| none of them           | A heading for the `items` inside it                                                            |

Messages: `An item has one link`, `A group fills itself`, `Two items have the same id`. They stand after `Invalid menu items`. A broken tree is an error of `cms.findMenu`, and the header is on every page, so check the file before you go on: `pnpm cms validate`.

Entries of a group are sorted by the field with the handle `date`, the newest first. Without this field the order is by key. The collection needs a `route`.

## What the site leaves out

- an item whose page is not published in this locale, **with everything inside it**;
- a heading or a group with nothing under it.

So a missing item is usually a missing translation of its page, not a mistake in the menu.

## Rendering

```ts
// src/routes/(site)/+layout.server.ts
const { locale, home } = cms.findSite(url.pathname);
return { locale, home, menu: await cms.findMenu('primary', locale) };
```

`cms.findMenu` returns `undefined` when there is no such menu, or `{ handle, locale, items }`. An item has:

- `label`, `items` (always a list);
- `href`: `undefined` for a heading and for a group;
- `data`: values of `item_fields`, such as `item.data.description`. Pictures of an item: `cms.findImages(item, 'icon')` in `load`.

```svelte
<script lang="ts">
	import type { SiteMenuItem } from '@snaga/cms/server';
	import { page } from '$app/state';

	let { items }: { items: SiteMenuItem[] } = $props();
</script>

{#snippet list(items: SiteMenuItem[])}
	<ul>
		{#each items as item, index (index)}
			<li>
				{#if item.href}
					<a href={item.href} aria-current={item.href === page.url.pathname ? 'page' : undefined}>
						{item.label}
					</a>
				{:else}
					<span>{item.label}</span>
				{/if}
				{#if item.items.length > 0}{@render list(item.items)}{/if}
			</li>
		{/each}
	</ul>
{/snippet}

<nav aria-label="Primary">{@render list(items)}</nav>
```

A menu can also stand in a shared section of the Visual Editor, see [compositions.md](compositions.md).

## Add a menu

1. `navigation/<handle>/menu.yaml` with a `title`.
2. `blueprints/navigation/<handle>.yaml` if it needs another depth or extra fields.
3. `navigation/<handle>/<origin locale>.yaml` with `items` and labels, then the other languages.
4. `cms.findMenu('<handle>', locale)` in the layout and markup for it. A new menu shows nothing by itself.
