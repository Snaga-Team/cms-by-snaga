# Content files

This page covers entry files: names, live and draft versions, system keys, rich text, deleted entries, and what you may write by hand.

## Files of an entry

```text
content/<collection>/<key>.<locale>.yaml         live: the site shows it
content/<collection>/<key>.<locale>.draft.yaml   draft: only the admin and previews show it
```

- `key`: `^[a-z0-9-]+$`. It is the permanent name of the entry in all locales. The id in references is `<collection>/<key>`.
- `locale`: one of the sites, such as `en` or `pt-BR`. `<key>` is the same in every language; the slug can differ.
- A file with another name (`first_post.en.yaml`, `First.en.yaml`, `post.yaml`) is **ignored without a message**.
- The file is a flat map: handles of blueprint fields and their values. There is no wrapper such as `fields:` and no front matter.

```yaml
# content/blog/designing-for-the-long-term.en.yaml
title: Designing for the long term
slug: designing-for-the-long-term
cover:
  - asset: "5a1d0c7e94b2"
date: "2026-12-22"
category:
  - term: categories/design
intro: Good systems outlive the people who made them.
```

## State

There is no key for the state. The files are the state:

| Files          | State in the admin  | On the site        |
| -------------- | ------------------- | ------------------ |
| only draft     | Draft               | nothing            |
| only live      | Published           | the live file      |
| live and draft | Unpublished changes | the live file      |

- **Writing `<key>.<locale>.yaml` publishes at once**, without checks and without review. To let a person look first, write `.draft.yaml`.
- A draft is a whole entry, not a difference. Copy the live file, then change the copy.
- When a draft exists and you change only the live file, the next publication replaces your change with the draft. Change both, or ask.
- Publishing in the admin renames the draft to the live file. Every locale is published on its own.
- A draft can be seen on the site only through a preview from the admin. `cms.findLiveEntry` gives nothing else to visitors.

The running server sees changed files in about a second. No restart is needed for `content/`, `globals/`, `navigation/`, `collections/` and `blueprints/`.

## Keys of the CMS

| Key                                                                | Meaning                                                                          | By hand                      |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ---------------------------- |
| `title`, `slug`                                                    | Fields that the CMS needs. `slug: /` is the home page                            | yes                          |
| `template`, `layout`                                               | Template (only in `pages`) and its variant, see [templates.md](templates.md)     | yes, only in the origin file |
| `meta_title`, `meta_description`                                   | SEO texts                                                                        | yes                          |
| `social_title`, `social_description`, `social_image`               | Open Graph. The image is `[{ asset: <id> }]`                                     | yes                          |
| `x_title`, `x_description`, `x_image`                              | The same for X                                                                   | yes                          |
| `canonical`                                                        | `[{ url: "https://…" }]` or `[{ entry: … }]`                                     | yes                          |
| `seo_index`, `seo_follow`                                          | `false` closes the page to search engines, or its links                          | yes                          |
| `author`                                                           | Id of an account. Roles use it: “edit own entries”                               | no: leave it out or keep it  |
| `translated_from`                                                  | What each translated field was made from, see [localization.md](localization.md) | no: keep it as it is         |

Entries without `author` are fine. `entry.data` includes `author`, so pass single values to the page and not the whole `entry.data`.

## What you may write by hand

Safe, when you follow the formats and run `pnpm cms validate` (see [cli.md](cli.md)):

- entry files, `content/pages/tree.yaml`, terms, global sets, menus, forms, collections, blueprints, fieldsets;
- also when the server runs. A person who has the same entry open gets a message about a conflict on saving.

Leave to the CMS:

- `data/`: accounts, sessions, submissions, history, prepared pictures. It is not in Git. Never edit, copy or commit it;
- everything in `.deleted` and `.versions` folders, files that begin with a dot;
- `author`, `translated_from`, `users` fields;
- entries in `seo/redirects.yaml` with `source: automatic` or `source: import`;
- `imports/`: what each import created. The CMS needs it to skip the same rows next time and to undo the import.

The CMS writes keys in a fixed order (`title`, `slug`, the rest by name) and drops comments of an entry file on the next save. Do not keep notes in comments there.

### Rename and move

- Change of address: change `slug`, not the file name. By hand there is no redirect from the old address. For a published page do it in the admin, or add a redirect in the section SEO.
- Renaming a key breaks every reference to it: `entry: blog/old-key` in fields, menus, `tree.yaml` and elements. `grep -rn 'blog/old-key'` before you do it.

### Create an entry

1. Read the blueprint: `blueprints/collections/<collection>/<blueprint>.yaml`, or `pnpm cms fields`.
2. Choose a key that is not taken, also not in `content/.deleted/<collection>/`.
3. Write the file of the origin locale first, then translations.
4. For `pages`, add the key to `content/pages/tree.yaml`.
5. `pnpm cms validate`.

Defaults of the blueprint are not added to files made by hand.

## Broken files

One entry file that cannot be read is left out on the site, and the log says `Invalid file <path>` with the reason. The admin shows it with a mark. Other files do more harm: a broken collection stops all pages, a broken menu tree or a broken description in `assets/` stops every page that uses a menu or a picture. A file without a required value or with a value of a wrong type is not broken: the site shows what it can. Typical YAML mistakes:

- a colon inside a plain text: `intro: Files too: this one` → quote it;
- a text that begins with `@`, `*`, `&`, `!`, `%`, `#`, `[` or `{` → quote it;
- tabs for indentation → use spaces.

## Rich text

A field of type `rich_text` holds a tree of nodes, not HTML:

```yaml
body:
  type: doc
  content:
    - type: heading
      attrs: { level: 2 }
      content:
        - { type: text, text: Why files }
    - type: paragraph
      content:
        - { type: text, text: "Read " }
        - type: text
          text: the guide
          marks:
            - type: link
              attrs: { href: /guide }
        - { type: text, text: " first." }
    - type: bulletList
      content:
        - type: listItem
          content:
            - type: paragraph
              content:
                - { type: text, text: One item, marks: [{ type: bold }] }
```

- Blocks: `paragraph`, `heading` (`attrs.level` 2, 3 or 4), `bulletList`, `orderedList`, `listItem`, `blockquote`, `codeBlock`. Inline: `text`, `hardBreak`.
- `listItem` and `blockquote` hold blocks, so put a `paragraph` inside. `text` always has a `text` that is not empty.
- Marks: `bold`, `italic`, `strike`, `code`, `link` (`attrs.href`: `https://…`, `/path`, `#part`, `mailto:`, `tel:`).
- A picture is a block of type `image`, never inside a `paragraph`, `heading` or `codeBlock`: `{ type: image, attrs: { asset: a1b2c3d4e5f6, alt: Our office, caption: Zagreb } }`. `asset` is the id of an image in Assets. `alt` and `caption` can be left out, and then `alt` comes from the file.
- No tables or HTML. Unknown nodes: `Body has formatting that this version does not know`. For richer pages use the Visual Editor, see [compositions.md](compositions.md).

On the site: `{@html data.body}` with `body: cms.richText(entry, 'body')` from `load`. It is safe HTML without classes. A picture is `<figure><img><figcaption>`, already in the right sizes: give `figure` its margins in your CSS. The site leaves out a picture whose file is gone.

## Deleted entries

Deleting in the admin moves all files of the entry to `content/.deleted/<collection>/<key>/` with a note `deleted.yaml`. People can restore it for 30 days, then the server removes it. Taxonomies, global sets, menus, forms, templates and shared sections do the same in `<folder>/.deleted/<handle>/`.

Do not make or edit these folders by hand. To delete by hand, remove the files (Git has the history), then the key in `tree.yaml` and in menus. To take a page off the site and keep it, rename `x.en.yaml` to `x.en.draft.yaml`, unless a draft is already there: then only delete the live file.

## Global sets

Texts that many pages share, such as contacts. They work like entries, but a set has one folder and no slug:

```text
blueprints/globals/contacts.yaml   fields
globals/contacts/set.yaml          title
globals/contacts/en.yaml           live values, en.draft.yaml is the draft
globals/contacts/de.yaml
```

```yaml
# globals/contacts/set.yaml
title: Contacts
standard: true
```

```yaml
# globals/contacts/en.yaml
email: hello@studionorth.example
phone: +385 1 555 0142
postcode: "10000"
country: Croatia
```

- `set.yaml`: `title` (required) and `standard` (`true`: listed first in the admin). Nothing else.
- The handle is the folder name: `^[a-z][a-z0-9_]*$`, so no hyphens.
- Read it with `await cms.findGlobal('contacts', locale)`: `{ handle, locale, data, inherited }`, or `undefined` when nothing is live. Pass it to `cms.findImages(contacts, 'logo')` and others like an entry.
- Translations and inheritance are the same as in entries. A locale without a file shows the origin.
