# Compositions

The exact YAML of a `visual_editor` field: elements, their props, styles, translations, and how to write them by hand.

## An element

The value of the field is a list of elements.

```yaml
editor:
  - id: hero
    component: section
    slots:
      children:
        - id: hero-title
          component: heading
          props:
            text: We build sites
            level: '1'
        - id: hero-button
          component: button
          props:
            label: Read the first post
            link:
              - entry: blog/first-post
```

| Key                 | What it is                                                               |
| ------------------- | ------------------------------------------------------------------------ |
| `id`                | Required. Letters, digits, `_`, `-`, up to 64. Unique in the whole field |
| `component`         | Required. A built-in element or one from `snaga.config.ts`               |
| `props`             | Values of its fields                                                     |
| `slots`             | Elements inside: name of the slot → list. `children` is the main slot    |
| `bind`              | Props taken from data, see [bindings](bindings.md)                       |
| `classes`, `styles` | The look, see [below](#styles)                                           |
| `name`              | Name in the list of layers                                               |
| `locked`            | `true`: closed for changes in the editor                                 |

There is no key `children` or `type` on an element: write `slots: { children: […] }` and `component`.

If the list is broken, the **whole field** is empty on the site, with a line in the log: `must be a list of elements`, `has something that is not an element`, `has two elements with the id “x”`, `goes at most 100 levels deep`.

An unknown prop or slot stays in the file and is not shown. A prop with a value of a wrong type is dropped.

## Built-in elements

`*` is required for publishing.

### Structure

`section`, `container`, `div`, `row`, `column`, `grid`: no props, the slot `children`. The look comes from styles.

### Text

| Element             | Props                                                                      |
| ------------------- | -------------------------------------------------------------------------- |
| `heading`           | `text`\*, `level`: `"1"`…`"6"`, a **string**                               |
| `paragraph`, `text` | `text`\*                                                                   |
| `rich_text`         | `content`\*: a document, see [below](#rich-text)                           |
| `list`              | `items`\*: `[{ text: One }, { text: Two }]`, `ordered`: `true` for numbers |
| `blockquote`        | `text`\*, `source`                                                         |

### Links and buttons

| Element      | Props                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `button`     | `label`\*, `link`\*, `variant`: `primary` or `secondary`. Slots `leading_icon`, `trailing_icon` (one `icon` or `svg`), `badge` (one `text`) |
| `link`       | `label`\*, `link`\*                                                                                                                         |
| `link_block` | `link`\*. Slot `children`: a whole block is a link. No button or link inside it                                                             |

A link is always a list with one item, and has exactly one target:

```yaml
link:
  - entry: pages/about # or term: categories/design, asset: 0f3c9a1b2d4e, url: https://example.com
    label: About us
    new_tab: true
    nofollow: true
```

`url` can be a full address, `/path`, `#part`, `mailto:` or `tel:`. For pages of this site use `entry`: the address follows the language and changes of the slug. A link to an entry that is not live gives nothing.

### Media

| Element       | Props                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `image`       | `image`\*: `[{ asset: 0f3c9a1b2d4e, alt: A cat }]`, one picture. The id is in the `.yaml` beside the file, see [assets](assets.md) |
| `video`       | `url`\*: a web address, `poster`: a picture                                                                                        |
| `icon`, `svg` | `svg`\*: the code, `alt`                                                                                                           |

### Other

| Element                | Props                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `divider`              | —                                                                                                                                                                                                 |
| `spacer`               | `height`\*: 1–4000                                                                                                                                                                                |
| `anchor` | `id`\*: a place for links such as `/pricing#faq`. No spaces and no `#`, and only once on a page. Visitors see nothing |
| `rectangle`, `ellipse` | `width`\*, `height`\*: 1–4000, `color`                                                                                                                                                            |
| `form`                 | `form`\*: `[{ form: "7c1e5a09b3d2" }]`, the `id` from its file and not the handle, `submit`: text of the button, `success`: `message` or `page`, `message`, `page`: a link. See [forms](forms.md) |
| `shared_section`       | `section`, `variant`. See [templates](templates.md#shared-sections)                                                                                                                               |
| `body`                 | Only in a template                                                                                                                                                                                |
| `page_body`            | The look of the page itself, see [below](#look-of-the-page)                                                                                                                                       |

An `anchor` stands before the element that the link opens. It is an empty `<div>` and moves nothing in a `section`, `container`, `div` or `column`. In a `row` or a `grid` it leads to the start of that container. Inside a card of a Collection List give its `id` a [source](bindings.md), or all cards have the same one.

**Defaults are not applied to files.** The editor writes them when it adds an element; the site does not. A `spacer` without `height` is 0px high. Write every value you need.

## Rich text

```yaml
content:
  type: doc
  content:
    - type: heading
      attrs: { level: 2 }
      content: [{ type: text, text: Prices }]
    - type: paragraph
      content:
        - { type: text, text: 'All prices are ' }
        - { type: text, text: without VAT, marks: [{ type: bold }] }
```

Blocks: `paragraph`, `heading` (levels 2–4), `bulletList`, `orderedList`, `listItem`, `blockquote`, `codeBlock`, `hardBreak`. Marks: `bold`, `italic`, `strike`, `code`, `link`. HTML is not accepted. See [fields](fields.md).

## Collection List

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
      - id: card
        component: link_block
        bind:
          link: { item: '@address' }
        slots:
          children:
            - id: card-title
              component: heading
              props: { level: '3' }
              bind:
                text: { item: title }
    empty:
      - id: no-posts
        component: paragraph
        props: { text: No posts yet. }
```

`children` is one card, repeated for every entry. `empty` is shown when nothing is found.

| Prop                            | Value                                                               |
| ------------------------------- | ------------------------------------------------------------------- |
| `collection`                    | `[{ entries_of: blog }]`. Entries of `pages` are not listed         |
| `terms`                         | `[{ term: categories/design }]`: entries with any of them           |
| `skip_current`                  | `true`: without the entry of this page                              |
| `sort`                          | `newest`, `oldest` (by the first date field), `title`, `title_desc` |
| `limit`                         | 1–100. If it is missing, up to 100 are shown                        |
| `pages`                         | `true`: pages with `?page=2`                                        |
| `previous`, `next`, `page_name` | Texts of the page links                                             |

- Only one list on a page can have `pages`. A page number that does not exist gives 404.
- A card cannot hold `collection_list`, `shared_section` or `body`.
- `"@address"` must be in quotes: `@` cannot start a plain value in YAML.

## Site search

One element is the box, the other is the list of results. They can be on different pages.

```yaml
- id: search
  component: search
  props:
    page:
      - entry: pages/search
    label: Search the site
    button: Search
- id: results
  component: collection_list
  props:
    source: search
    limit: 10
    pages: true
  slots:
    children:
      - id: result
        component: link_block
        bind: { link: { item: '@address' } }
        slots:
          children:
            - id: result-title
              component: heading
              props: { level: '2' }
              bind: { text: { item: title } }
            - id: result-text
              component: paragraph
              bind: { text: { item: '@excerpt' } }
```

- `page` is the page that has the list with `source: search`. The question is in `?q=`.
- Cards of a search have only `title`, `@excerpt` and `@address`.
- Texts: `search_prompt`, `search_empty`, `search_preparing`, `search_limited`.
- What is searched is chosen in Settings → General: `search.collections` in `settings/project.yaml`.

## Styles

```yaml
- id: hero-title
  component: heading
  props: { text: We build sites, level: '1' }
  classes:
    root: [eyebrow]
  styles:
    root:
      desktop:
        default:
          font-size: 48px
          color: var(--snaga-ink)
        hover:
          opacity: '0.8'
      mobile:
        default:
          font-size: 32px
```

The order is part → breakpoint → state → property.

- **Part**: `root` for most elements. `button`: `root`, `label`. `form`: `root`, `button`. `search`: `root`, `label`, `input`, `button`. `collection_list`: `root`, `item`, `list_pages`, `list_page`, `list_page_current`. Yours: `styles` in [components](components.md).
- **Breakpoint**: `desktop` is for all widths, `tablet` is up to 1023.98px, `mobile` up to 767.98px. Smaller ones override.
- **State**: `default`, `hover`, `focus`, `focus_visible`, `pressed`, `disabled`, `current`, `checked`, `open`.
- **Property**: long names only. `padding: 4px` is ignored; write `padding-top`, `padding-right` and so on. The same for `margin`, `border`, `background`, `gap` (`row-gap`, `column-gap`), `flex`, `font` and `inset`.
- **Value**: valid CSS, up to 1000 characters. A variable is the whole value: `var(--snaga-ink)`, not `calc(var(--snaga-gap) * 2)`. No `url()`. A picture is `background-image: [{ asset: 0f3c9a1b2d4e }]`.

Unknown parts, breakpoints, states and properties are ignored without an error: check the spelling first when a style does not work. `pnpm cms validate` warns about them.

`classes` are the names of files in `styles/classes/`, a later one is stronger. Order, weak to strong: CSS of the site → look of the component → classes → own `styles`. See [theme](theme.md).

### Look of the page

```yaml
- id: page-body
  component: page_body
  styles:
    root:
      desktop:
        default:
          background-color: var(--snaga-paper)
```

It styles `<body>`. The id must be `page-body`, at the top level. It has no props and no slots.

## Translations

The value of the field in another language is one of three:

1. **Empty.** The page of the origin language is shown.
2. **Texts of its own over the layout of the origin.** The usual way:

   ```yaml
   # about.de.yaml
   title: Über uns
   slug: ueber-uns
   editor:
     by-element:
       hero-title:
         props:
           text: Wir bauen Websites
         styles:
           root:
             desktop:
               default:
                 font-size: 40px
   ```

   Keys are the ids of elements. Only `props` and `styles` are allowed inside. An element without a text here shows the text of the origin.

3. **A list of elements.** A layout of its own: it does not follow the origin any more.

A prop with `localizable: false` always comes from the origin. The key `translated_from` is written by the CMS; do not add it. See [localization](localization.md).

## Short form

`pnpm cms page show` and `page put` have the same elements in less than half the size. Files never have this form: the command writes the usual one. See [cli](cli.md#page).

```yaml
- section:
    - heading: One price for everybody
      level: 2
      class: title_section
    - button: Read more
      to: pages/docs
      variant: primary
      css: 'padding: 0 $gap | mobile: padding: 0 | hover: opacity: 0.8'
  id: pricing
  name: Pricing
  class: section
```

The first key is the component. Its value is the main text, or the list of elements in the slot `children`. The main field is the first required one with a text or a picture: `pnpm cms page kit` shows it. The other keys are properties of the component, except these:

| Key      | What it is                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `id`     | Made from the id around it and the name when it is missing                                                               |
| `name`   | In the layers of the editor                                                                                              |
| `class`  | Classes of `root` with spaces, or by part: `{ root: card, title: lead }`                                                 |
| `css`    | Styles of `root`, or by part                                                                                             |
| `to`     | The link: an entry such as `pages/about`, or an address. One with a label or a new tab is written as the property itself |
| `alt`    | Of a picture that is the value of the first key                                                                          |
| `in`     | The elements in `children`, when the first key has a text                                                                |
| `slots`  | Elements of the other slots                                                                                              |
| `props`  | Properties whose names are in this table, and data that the component no longer has a field for                          |
| `styles` | Styles that one line cannot say, such as a picture of the library                                                        |
| `node`   | Everything else that an element can have: `bind`, `locked`                                                               |

`css` is `property: value; …`. Blocks are separated by `|`, and begin with a width, a state or both: `tablet:`, `hover:`, `mobile hover:`. `$gap` is `var(--snaga-gap)`. `padding`, `margin`, `inset`, `gap`, `overflow`, `border-radius`, and `border`, `border-top` and `outline` with all three values are written out. All other properties have their long names.

An element in the usual form, with `component`, is taken too. `show` gives it for what has no short form.

## Writing by hand

Prefer the [short form](#short-form) and `pnpm cms page put`: it makes these checks itself.

1. Look for `<key>.<locale>.draft.yaml`. If it exists, a person has work there: change the draft, or ask.
2. Do not change ids that exist: translations refer to them. Give new elements new, readable ids.
3. Quote strings that look like numbers: `level: "2"`.
4. `link`, `image`, `form`, `collection` are lists, even with one item.
5. Check that the target exists: `content/<collection>/<key>.<locale>.yaml`, the id of the asset, the handle of the form.
6. Run `pnpm cms validate`, then open the page. `pnpm cms components` shows what can be used. See [cli](cli.md).
