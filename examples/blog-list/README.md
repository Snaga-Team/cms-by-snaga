# Blog list

The built-in `collection_list` does the job: `/example-blog`. It finds published entries, sorts them and makes pages. What stands in its slot `children` is one card, repeated for each entry.

A card can be a `link_block` with a `heading` and a `paragraph`. The component `post_card` is here for the date: text elements cannot show a date.

## 1. Component

[PostCard.svelte](src/lib/components/PostCard.svelte) writes the date in the language of the page:

```svelte
<h2><a href={link.href}>{title}</a></h2>
<time datetime={date}>{format.format(new Date(date))}</time>
```

## 2. Registration

[snaga.config.ts](snaga.config.ts). A binding needs a field of the same type:

```ts
post_card: {
	fields: [
		{ handle: 'title', type: 'text', required: true },
		{ handle: 'link', type: 'link' },
		{ handle: 'date', type: 'date' },
		{ handle: 'text', type: 'textarea' },
	],
},
```

[The blueprint](blueprints/collections/blog/post.yaml) of posts gets a date, the same in all languages, and the posts have it:

```yaml
- { handle: date, type: date, localizable: false }
```

## 3. Composition

`const components = { post_card: PostCard };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>). Nothing changes in `+page.server.ts`: the list loads its entries itself.

## 4. YAML

[example-blog.en.yaml](content/pages/example-blog.en.yaml):

```yaml
- id: posts
  component: collection_list
  props:
    collection:
      - entries_of: blog
    sort: newest
    limit: 6
    pages: true
  slots:
    children:
      - id: post
        component: post_card
        bind:
          title:
            item: title
          link:
            item: "@address"
          date:
            item: date
```

## 5. Check

`pnpm cms validate`, then open `/example-blog`: the post of December is first. With `limit: 1` there are links to pages, and `?page=2` has the other post.

## Traps

- `item` is a field of the entry in the card, `entry` is a field of the page around the list. `"@address"` is the page of the entry, in quotes.
- `newest` goes by the first date field of the blueprint. Without one the order is by title.
- Dates in YAML are text: `date: "2026-12-08"`. Format them in UTC, or some visitors see the day before.
- Only one list on a page can have `pages: true`.
- No list inside a card. Without entries the slot `empty` is shown.
- The menu of the template follows the same order, so the date changes it too.
