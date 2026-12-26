# Blueprints

This page covers the files in `blueprints/` and `fieldsets/`: which fields an entry, a term, a global set or a menu item has, how the form is laid out, conditions and validation.

Every field type with its options and stored value is in [fields.md](fields.md).

## Where the files are

| File                                                 | Describes                                              |
| ---------------------------------------------------- | ------------------------------------------------------ |
| `blueprints/collections/<collection>/<blueprint>.yaml` | Entries. The name comes from `blueprint` in the collection |
| `blueprints/taxonomies/<taxonomy>.yaml`              | Terms. Only `text` and `textarea` fields               |
| `blueprints/globals/<set>.yaml`                      | A global set. Without the file the set has no fields   |
| `blueprints/navigation/<menu>.yaml`                  | Items of a menu. Other keys, see [navigation.md](navigation.md) |
| `fieldsets/<handle>.yaml`                            | Fields to reuse inside groups and repeaters            |

```yaml
# blueprints/collections/blog/article.yaml
title: Article
fields:
  - { handle: title, type: text, required: true }
  - { handle: slug, type: text, required: true }
  - { handle: intro, type: textarea }
  - { handle: cover, type: assets, container: images, max: 1 }
  - { handle: date, type: date, localizable: false }
  - handle: category
    type: taxonomy
    taxonomy: categories
    max: 1
    create: true
  - { handle: editor, type: visual_editor }
```

Top keys: `title` (required), `fields` (required list, can be empty), `tabs` (optional layout).

## Keys of every field

| Key            | Default          | Meaning                                                                                      |
| -------------- | ---------------- | -------------------------------------------------------------------------------------------- |
| `handle`       | required         | Key in the entry file: `^[a-z][a-z0-9_]*$`. No hyphens                                       |
| `type`         | required         | See [fields.md](fields.md)                                                                   |
| `label`        | from the handle  | `cover_image` becomes “Cover image”                                                          |
| `instructions` |                  | Help under the label                                                                         |
| `placeholder`  |                  | Text in an empty input                                                                       |
| `required`     | `false`          | Must be filled before publishing. A draft can be incomplete                                  |
| `localizable`  | `true`           | `false`: one value for all locales, see [localization.md](localization.md)                   |
| `section`      | first section    | Handle of a section in `tabs`                                                                |
| `width`        | by type          | `25`, `33`, `50`, `66`, `75` or `100` percent of the form                                    |
| `visibility`   | `editable`       | `editable`, `readonly` or `hidden`. It is only about the form, not a protection of data      |
| `conditions`   |                  | See below                                                                                    |
| `error`        | a standard text  | Message when a rule of the field is broken. Not used for “is required”                       |
| `default`      |                  | Value of a new entry, in the stored form of the type                                         |
| `default_from` |                  | `current_date` (date, time, datetime), `current_user` (users) or `current_locale` (text)     |

Defaults are written into the file when the entry is created **in the admin**. They do nothing for an entry file that you write by hand, and the site does not add them.

An unknown key in a field is ignored without an error, so check the spelling: `requried: true` does nothing. An unknown `type` keeps its value, but nobody can edit it.

## System fields and kept names

- `title` is always there and required. `slug` is there and required when the collection has a route (and in `pages`). You can declare them to set a label or an order; their type must be `text`: `"slug" is a system field and must have type text`.
- Terms always have both. Global sets have no system fields.
- These handles are refused at the top level: `author`, `translated_from`, `template`, `layout`, `meta_title`, `meta_description`, `social_title`, `social_description`, `social_image`, `x_title`, `x_description`, `x_image`, `canonical`, `seo_index`, `seo_follow`. Error: `"author" is kept by the CMS. Use another handle, such as author_name`.
- Also avoid `constructor`, `parent` and `seo` in collections, and `asset`, `term`, `entry`, `user`, `constructor` inside groups and repeaters.
- `editor` is for the field of type `visual_editor` only. A collection has at most one such field, at the top level, and needs a route. The collection `pages` should always have it.
- A `date` field named `date` is what menus use to find the newest entries. A `taxonomy` field named `category` is what the list of entries shows and filters by.

The SEO tab (`meta_title` and others) appears by itself for entries with a page. Do not declare it.

## Tabs and sections

Without `tabs` the form has the tab Content with one section `main`, and the tab Sidebar with the section `sidebar`. So `section: sidebar` works without any layout.

```yaml
# blueprints/collections/events/event.yaml
title: Event
tabs:
  - handle: content
    label: Content
    sections:
      - { handle: main, label: Main }
      - handle: place
        label: Place
        instructions: Only for events that people visit
        conditions:
          - action: hide
            rules:
              - { field: online, operator: equals, value: true }
  - handle: sidebar
    label: Sidebar
    sections:
      - { handle: sidebar, label: Sidebar }
fields:
  - { handle: title, type: text, required: true }
  - { handle: slug, type: text, required: true, section: sidebar }
  - { handle: online, type: toggle, section: sidebar }
  - { handle: street, type: text, section: place }
  - handle: ticket_url
    type: text
    format: url
    conditions:
      - action: require
        rules:
          - { field: online, operator: equals, value: true }
```

- Tab: `handle`, `label`, `sections`. Section: `handle`, `label`, `instructions`, `conditions`.
- Handles of tabs are unique, and handles of sections are unique in the whole blueprint.
- `content` is always the first tab and `sidebar` always the last. A missing one is added.
- A field with an unknown `section` goes to the first section. No error is shown.
- A tab with the handle `seo` puts your sections after those of the CMS on the SEO tab.

Tabs only arrange the form. They change nothing in the entry file: values are flat.

## Conditions

A field and a section can have a list of conditions:

```yaml
conditions:
  - action: show
    match: any
    rules:
      - { field: kind, operator: one_of, value: [talk, workshop] }
      - match: all
        rules:
          - { field: price, operator: greater, value: 0 }
          - { field: ticket_url, operator: empty }
```

| Part       | Values                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `action`   | `show`, `hide`, `require`, `lock` (read only)                                                                    |
| `match`    | `all` (default) or `any`. In a nested group it is required                                                       |
| `operator` | `equals`, `differs`, `contains`, `not_contains`, `empty`, `not_empty`, `greater`, `less`, `one_of`, `none_of`    |
| `value`    | Text, number or boolean. A list for `one_of` and `none_of`. Nothing for `empty` and `not_empty`                  |

- `field` is the handle of a field on the same level. Inside a repeater it is a field of the same row.
- A toggle that nobody touched counts as `false`. Dates are compared as text, so write `"2027-01-01"`.
- For `assets`, `taxonomy`, `entries`, `users` and `forms` the ids are compared: `value: categories/design`.
- A hidden field is not required and not checked. **Its value stays in the file, and the site still gets it.** Repeat the condition in your component when it matters.
- `title` and `slug` ignore conditions. Fields of terms and of menu items have none.
- Conditions must not go in a circle.

## Validation

Rules of a type (`min`, `max_length`, `pattern`, `format`, `types`, …) and `required` are checked when somebody publishes in the admin. A draft is only checked for the type of each value. The site checks nothing: a live file with a wrong value is shown as it is, or the value is left out. After writing files by hand run `pnpm cms validate`, see [cli.md](cli.md).

## Groups, repeaters and fieldsets

`group` and `repeater` have fields of their own, either in `fields` or from `fieldset`, not both: `Use fieldset or fields, not both`.

```yaml
# fieldsets/address.yaml
title: Address
fields:
  - { handle: street, type: text }
  - { handle: city, type: text, required: true }
```

```yaml
# blueprints/collections/shops/shop.yaml
title: Shop
fields:
  - { handle: title, type: text, required: true }
  - { handle: address, type: group, fieldset: address }
  - handle: hours
    type: repeater
    max: 7
    fields:
      - { handle: day, type: text }
      - { handle: open, type: time }
```

- A fieldset file has `title`, `fields` and optional `sections` (a list like in a tab). `sections` can also stand in a group or a repeater without a fieldset.
- Groups, repeaters and fieldsets go at most 3 levels deep: `Nested fields go at most 3 levels deep`.
- `There is no fieldset “…”` and `The fieldset contains itself: …` break the blueprint.
- `unique`, `localizable: false` and `visual_editor` work only at the top level.

## Changing a blueprint of a site with content

- Adding an optional field is safe.
- Removing a field leaves its values in entry files. They do no harm, and `entry.data` still has them.
- Renaming a handle by hand does not move values. Rename the key in every entry file (live and draft, all locales), or rename the field in the admin, which does it for you.
- A new `required` field does not break live pages, but the next publication of each entry asks for it.
- Check where the site code reads the handle: `cms.findImages(entry, 'cover')`, `entry.data.intro`, `data-snaga-field="intro"`.
