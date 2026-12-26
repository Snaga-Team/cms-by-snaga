# Templates and shared sections

Layouts around the content of an entry (`templates/`) and parts of a page used in many places (`sections/`).

## Files

```
templates/page/
├── template.yaml        # the template itself
├── default.yaml         # the main variant
├── wide.yaml            # another variant
└── wide.draft.yaml      # its draft, not on the site
```

The folder name is the handle of the **template**, not of a collection. One template can serve several collections.

```yaml
# templates/page/template.yaml
title: Page
collection: pages
```

| Key | What it is |
| --- | --- |
| `title` | Name in the admin |
| `collection` | The collection whose fields the editor offers for bindings. It does not turn the template on |
| `standard` | `true` marks a standard template |

```yaml
# templates/page/default.yaml
title: Default
editor:
  - id: title
    component: heading
    props: { level: "1" }
    bind: { text: { entry: title } }
  - id: intro
    component: paragraph
    bind: { text: { entry: intro } }
  - id: body
    component: body
```

`editor` is a list of elements as in [compositions](compositions.md). `bind` takes values from the entry, see [bindings](bindings.md).

## The Body

`component: body` is the place where the entry puts its own elements: the first field of type `visual_editor` in its blueprint. A template needs exactly one, otherwise it cannot be published: `Add Body: this is where entries put their own content` or `A template has one Body`. If the entry has no elements, nothing is shown there.

## Which template an entry gets

1. An entry of the collection `pages` can name one itself:

   ```yaml
   # content/pages/about.en.yaml
   title: About
   slug: about
   template: page
   ```

2. Entries of other collections, and pages that name none, take `template` of the collection:

   ```yaml
   # collections/blog.yaml, one more key
   template: article
   ```

3. With neither, there is no template: `cms.findLayout(entry)` returns `undefined`.

`template` in an entry of any other collection is ignored.

### Variants

`layout: wide` in an entry takes `wide.yaml`. If there is no such live variant, the site uses `default.yaml`. The handle of a variant has small letters, digits and `_`. `template`, `section`, `deleted` and `constructor` are taken.

## `findLayout` or own markup

`findLayout` returns the whole page: the template with the body in it. The route shows either it or its own markup:

```svelte
{#if data.layout}
	<Composition value={data.layout} {components} />
{:else}
	<h1 data-snaga-field="title">{data.title}</h1>
	<Composition value={data.body} {components} />
{/if}
```

Common mistakes:

- Rendering `body` after `layout`: the content is on the page twice.
- A route without `findLayout`: templates have no effect.
- Only `wide.yaml` and no live `default.yaml`: entries without `layout` have no template.
- Expecting `collection: blog` in `template.yaml` to turn the template on. Set `template` in `collections/blog.yaml`.

Use a template when designers must change the layout. Use own markup when the page needs code that components cannot give.

## Shared sections

A header, a footer or a banner, edited once and shown everywhere.

```yaml
# sections/promo/section.yaml
title: Promo
```

```yaml
# sections/promo/default.yaml
title: Default
editor:
  - id: promo-text
    component: paragraph
    props:
      text: Free delivery this week.
  - id: promo-email
    component: text
    bind:
      text: { global: contacts, field: email }
```

Put it on a page or in a template:

```yaml
- id: promo
  component: shared_section
  props:
    section: promo
    variant: default
```

- `variant` can be left out. A variant that is missing falls back to `default`.
- There is no entry inside a section, so `bind: { text: { entry: title } }` gives nothing. Values of a [global set](content.md) work.
- A section cannot hold another one: `A shared section cannot have another one inside`. It cannot hold `body` or `page_body` either.
- A section cannot be inside a card of a Collection List.
- A section without a live file shows nothing.

## Publishing

By hand, a file without `.draft` is live at once. In the admin, publishing also checks what the page uses:

- `The template “x” is gone`
- `The layout “x” is gone. Choose another one`
- `The shared section “x” is gone`, `… is not published yet`, `… has no published variant “v”`

A change in a template or section is seen at once on every page that uses it. Before removing one, search for its handle: `grep -rn "template: page" content collections`.
