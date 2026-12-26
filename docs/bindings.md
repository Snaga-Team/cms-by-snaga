# Bindings

How a prop of an element takes its value from an entry, a card of a list, a global set or a file.

```yaml
- id: title
  component: heading
  props:
    level: "1"
    text: Untitled
  bind:
    text: { entry: title }
```

`bind` is on the element, beside `props`: prop → source. If the source is empty or does not fit, the value in `props` is shown (`Untitled` here).

## Sources

| Source | Takes from | Where it works |
| --- | --- | --- |
| `{ entry: title }` | A field of the entry of this page | Templates and the entry's own elements |
| `{ item: title }` | A field of the entry of this card | Only in the slot `children` of a `collection_list` |
| `{ item: "@address" }` | The address of that entry | The same, for a prop of type link |
| `{ item: "@excerpt" }` | The part of the text that was found | The same, with `source: search` |
| `{ global: contacts, field: email }` | A [global set](content.md) | Everywhere |
| `{ file: [{ asset: 0f3c9a1b2d4e }] }` | A file from [assets](assets.md) | Everywhere |
| `{ file: [{ asset: 0f3c9a1b2d4e }], text: alt }` | Its text: `title`, `alt` or `description` | Everywhere |

Any other key in a source is an error. A field is named by its handle at the top level: `billing.city` or `slides.0.image` does not work.

## In a template

```yaml
# templates/article/default.yaml
title: Default
editor:
  - id: title
    component: heading
    props: { level: "1" }
    bind:
      text: { entry: title }
  - id: cover
    component: image
    bind:
      image: { entry: cover }
  - id: body
    component: body
```

`cover` must be a field of type `assets` in the blueprint. A field that the blueprint of an entry does not have gives nothing.

In a [shared section](templates.md#shared-sections) `entry` gives nothing: use `global`.

## In a card of a Collection List

```yaml
- id: posts
  component: collection_list
  props:
    collection:
      - entries_of: blog
    limit: 6
  slots:
    children:
      - id: card
        component: link_block
        bind:
          link: { item: "@address" }
        slots:
          children:
            - id: card-title
              component: heading
              props: { level: "3" }
              bind:
                text: { item: title }
            - id: card-intro
              component: paragraph
              bind:
                text: { item: intro }
```

- `item` is the entry of the card. `entry` also works in a card, and is the entry of the **page**.
- `"@address"` needs a collection with a `route`, see [collections](collections.md). Keep the quotes: YAML does not allow `@` at the start of a plain value.
- In the slot `empty` there is no `item`.
- Search results have only `title`, `@excerpt` and `@address`.

## What fits what

| Prop of the element | Field it can take |
| --- | --- |
| `text`, `textarea` | `text`, `textarea`, `number` |
| `rich_text`, `number`, `toggle`, `date`, `time`, `datetime`, `color`, `link`, `users`, `forms` | The same type |
| `assets` | `assets` of the same container. The built-in `image` takes any container |
| `entries` | `entries` whose collections the prop allows |
| `taxonomy` | `taxonomy` of the same taxonomy |
| `select`, `radio`, `repeater`, `group`, `menu` | Cannot be bound |

- A `file` goes to `assets` and `link`; with `text`, to `text` and `textarea`.
- If the prop has `max: 1` and the field has several values, the first is taken.
- A date does not go to a text prop. Make a component with a `date` field and format it there.
- `heading.level` and `button.variant` are of type `select`, so they cannot be bound.
- Settings of a `collection_list` and `page` of `search` cannot be bound: `this setting is not taken from data. Unbind it`. Their texts can.

A required prop that is bound does not have to be in `props`.

## Mistakes

| What you see | Reason |
| --- | --- |
| `the field “x” no longer exists. Choose another source` | No such handle in the blueprint |
| `… cannot supply …` | The types do not fit, see the table |
| `shows an entry of a list, so it can only be in a Collection List, in its Item` | `item` outside a card |
| Nothing on the page, no error | The field is empty in this entry, or `entry` is in a shared section |
| The page has the text from `props` | The source is empty: this is the fallback |

The admin tells these when it publishes. For files edited by hand run `pnpm cms validate`, see [cli](cli.md).
