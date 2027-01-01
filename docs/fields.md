# Field types

This page covers every field type: its options in a blueprint, the exact value in the YAML file, and how the site reads it.

Keys that all fields have (`handle`, `required`, `localizable`, `conditions`, …) are in [blueprints.md](blueprints.md#keys-of-every-field). The functions of `cms` are in [server-api.md](server-api.md).

## All types

“Direct” means `entry.data.<handle>`; its type is `unknown`, so check it: `typeof intro === 'string'`.

| Type                      | Options                                                                  | Stored value                                       | Read on the site with                            |
| ------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------ |
| `text`                    | `min_length`, `max_length`, `format`, `pattern`, `unique`                | string                                             | direct                                           |
| `textarea`                | `min_length`, `max_length`, `rows`                                       | string with line breaks                            | direct                                           |
| `rich_text`               | `max_length`, `allow`                                                    | `{ type: doc, content: […] }`                      | `cms.richText(entry, 'body')` for `{@html}`      |
| `number`                  | `integer`, `min`, `max`, `step`, `precision`                             | number                                             | direct                                           |
| `toggle`                  | `on_label`, `off_label`                                                  | `true` or `false`                                  | direct; missing means off                        |
| `select`                  | `options`, `multiple`, `min`, `max`                                      | string; list of strings with `multiple: true`      | direct                                           |
| `radio`                   | `options`                                                                | string                                             | direct                                           |
| `checkboxes`              | `options`, `min`, `max`                                                  | list of strings                                    | direct                                           |
| `date`                    | `min`, `max`                                                             | `"2027-01-31"`                                     | direct                                           |
| `time`                    | `min`, `max`, `step` (minutes)                                           | `"09:30"`                                          | direct                                           |
| `datetime`                | `min`, `max`, `step` (minutes)                                           | `"2027-01-31T09:30"`, no seconds, no zone          | direct                                           |
| `assets`                  | `container` (required), `folder`, `types`, `min`, `max`                  | `[{ asset: <id>, alt?: string }]`                  | `cms.findImages` or `cms.findFiles`              |
| `link`                    | `targets`                                                                | list with one link, see below                      | `cms.findLink`                                   |
| `entries`                 | `collections` (required), `min`, `max`                                   | `[{ entry: blog/first-post }]`                     | `cms.findEntries`                                |
| `taxonomy`                | `taxonomy` (required), `min`, `max`, `display`, `create`                 | `[{ term: categories/design }]`                    | `cms.findTerms`                                  |
| `users`                   | `min`, `max`                                                             | `[{ user: <account id> }]`                         | `cms.findPeople`                                 |
| `forms`                   | `forms` (allowed ids), `min`, `max`                                      | `[{ form: <form id> }]`                            | `cms.findForms`, then `<Form>`                   |
| `group`                   | `fields` or `fieldset`, `sections`                                       | map                                                | direct; paths such as `billing.logo` in `cms.find…` |
| `repeater`                | `fields` or `fieldset`, `sections`, `min`, `max`, `ordering`             | list of maps                                       | direct; paths such as `slides.0.image`           |
| `visual_editor`           | none                                                                     | list of elements                                   | `cms.findComposition`, then `<Composition>`      |
| `color`                   | `palette`, `custom`                                                      | `"#c0471a"`                                        | direct                                           |
| `code`                    | `language`                                                               | string                                             | direct                                           |
| `json`                    | none                                                                     | **string** with JSON inside                        | `JSON.parse(entry.data.x)`                       |
| `instructions`, `divider` | none                                                                     | nothing                                            |                                                  |

Three more types are only for fields of components, not for blueprints: `menu` (`primary`, a handle as text), `collection` (`[{ entries_of: blog }]`) and `collection_terms` (`[{ term: … }]`). See [components.md](components.md).

## Rules for stored values

- Relations are **always lists**, also with `max: 1`: `cover: [{ asset: 5a1d0c7e94b2 }]`. A plain `cover: 5a1d0c7e94b2` is not read.
- The maps inside relations are strict. An extra key makes the value invalid: `Cover must be a list of files`.
- An empty text, list or map counts as empty. In a translation an empty value takes the one of the origin.
- Quote texts that YAML reads as something else: `postcode: "10000"`, `color: "#c0471a"` (without quotes it is a comment, so the value is empty), `answer: "true"`.
- Quote ids of files and forms. `123456789012` and `5e1234567890` are numbers in YAML, and such an id is not found.

## text and textarea

```yaml
fields:
  - handle: email
    type: text
    format: email
  - handle: sku
    type: text
    pattern: "[A-Z]{3}-[0-9]{4}"
    unique: true
    error: Use a code such as ABC-1234
  - { handle: intro, type: textarea, max_length: 300, rows: 4 }
```

- `format`: `email`, `url` (a full `http(s)` address) or `phone`.
- `pattern` is a regular expression for the whole text, with the flag `u`.
- `unique`: no other published entry of the collection has the same text in this locale. Case does not matter.

## rich_text

`allow` is a list of `heading`, `bold`, `italic`, `strike`, `link`, `bullet_list`, `ordered_list`, `quote`, `code`, `image`. Everything is allowed without it. The format of the value is in [content.md](content.md#rich-text). HTML and Markdown in the value do not work: `Body must be formatted text`.

## number, options and dates

- `number`: `integer: true` wants a whole number, `precision` limits digits after the point. `step` is only for the arrows of the input.
- `select`, `radio`, `checkboxes`: `options` is required: `[{ value: s, label: Small }]`. Both keys are needed, and values are unique. The entry has the `value`; to show the label, look it up yourself. `min` and `max` count the chosen options.
- `date`, `time`, `datetime`: `min` and `max` have the same form as the value. There is no time zone in the value. The first `date` field orders a Collection List, and a field with the handle `date` orders groups in menus.

## assets

```yaml
fields:
  - { handle: cover, type: assets, container: images, max: 1 }
  - { handle: brochure, type: assets, container: documents, types: [pdf], max: 1 }
  - { handle: photos, type: assets, container: images, folder: press/2027, max: 12 }
```

```yaml
cover:
  - asset: "5a1d0c7e94b2"
    alt: Concrete walls in the morning
```

- `container` is a handle from `assets/<handle>.yaml`, see [assets.md](assets.md), or `'*'` for any container. `folder` also takes folders inside it.
- `types`: `jpeg`, `png`, `webp`, `avif`, `gif`, `pdf`, `woff2`.
- `alt` is for this place only; without it the text of the file is used.
- `asset` is the `id` in the description next to the file, never a path.
- `cms.findImages` gives only pictures, `cms.findFiles` only other files.

## link

`targets` limits the kinds: `page`, `entry`, `term`, `asset`, `url`, `email`, `phone`, `anchor`.

```yaml
button:
  - entry: pages/contact
    label: Write to us
```

- Exactly one target: `entry: <collection>/<key>`, `term: <taxonomy>/<key>`, `asset: <id>` or `url`.
- `url` is `https://…`, `/path`, `#part`, `mailto:…` or `tel:…`. Prefer `entry` for pages of the site: the link follows the page when its address changes, and leads to the version in the same locale.
- Optional: `label`, `new_tab`, `nofollow`, `sponsored`.
- `cms.findLink` returns `{ href, label, target?, rel? }`, or `undefined` when the target is not on the site. `label` falls back to the title of the target.

```svelte
{#if data.button}
	{@const { label, ...link } = data.button}
	<a {...link}>{label}</a>
{/if}
```

## entries

`[{ entry: team/anna }]`: the collection and the key (the file name without the locale). `cms.findEntries` returns live entries in the locale of the page, each with `data` and `address`. An entry that is not published in this locale is left out.

## taxonomy

`display` is `select` (default) or `checkboxes`. `create: true` lets people add a term in the form. `cms.findTerms` returns `{ taxonomy, title, slug, address, texts }`; `address` is `undefined` when the taxonomy has no route.

## users and forms

- `users`: the id of an account from the database in `data/`, not a name or an email. You cannot know it from the files, so leave the field to people. `cms.findPeople` returns `[{ name }]`.
- `forms`: `[{ form: "7c1e5a09b3d2" }]`: the `id` from `forms/<handle>/form.yaml`, not the handle. See [forms.md](forms.md#put-a-form-on-a-page).

## group and repeater

```yaml
fields:
  - handle: billing
    type: group
    fields:
      - { handle: company, type: text }
      - { handle: logo, type: assets, container: images, max: 1 }
  - handle: slides
    type: repeater
    min: 1
    max: 8
    fields:
      - { handle: caption, type: text }
      - { handle: image, type: assets, container: images, max: 1 }
```

```yaml
billing:
  company: Studio North
  logo:
    - asset: "5a1d0c7e94b2"
slides:
  - caption: Morning
    image:
      - asset: "5a1d0c7e94b2"
  - caption: Evening
```

To read files of all rows, ask for each row by its number:

```ts
const rows = Array.isArray(entry.data.slides) ? entry.data.slides : [];
const slides = await Promise.all(
	rows.map(async (row, index) => ({
		caption: row.caption,
		image: (await cms.findImages(entry, `slides.${index}.image`))[0],
	})),
);
```

A translation has its own whole group or its own whole list, or takes all of it from the origin. Single rows are not merged. `ordering: false` closes the change of the order in the form.

## visual_editor, color, code, json

- `visual_editor`: the page of elements, see [compositions.md](compositions.md). Use the handle `editor`. At most one in a blueprint, only in a collection with pages. It is always 100 percent wide.
- `color`: `palette: [{ value: "#c0471a", label: Rust }]`. `custom: false` allows only the palette, which must not be empty then. The value has six digits: `#fff` is not valid.
- `code`: `language` is only for the editor: `plain`, `html`, `css`, `javascript`, `typescript`, `json`, `yaml`, `markdown`, `sql`, `bash`, `php`, `python`.
- `json`: the value is text. YAML maps are refused: `Settings must be text`.

```yaml
settings: |
  { "columns": 3 }
```
