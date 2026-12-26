# Localization

This page covers languages of a site: where the list is, prefixes and domains, translated files, what a translation takes from the origin, and fields that are the same everywhere.

## Sites

One site is one language. The list starts in `snaga.config.ts`:

```ts
export default defineConfig({
	name: 'My site',
	sites: [
		{ locale: 'en', prefix: '' },
		{ locale: 'de', prefix: '/de' },
		{ locale: 'fr', prefix: '', domain: 'https://studio.fr' },
	],
});
```

| Key      | Value                                                                                    |
| -------- | ---------------------------------------------------------------------------------------- |
| `locale` | `de` or `pt-BR`. The same text stands in file names                                      |
| `prefix` | Required. `''` or `/de`, lower case, without a slash at the end                          |
| `domain` | Optional: `https://studio.fr`. A site with a domain has `prefix: ''`                     |

- The **first site is the origin**. All other languages take missing values from it.
- The origin has no `domain`: its address is the variable `ORIGIN` of the server.
- Locales and addresses are unique: `Duplicate locale`, `Duplicate prefix`. `/admin`, `/_app` and `/_assets` cannot be prefixes.

**When people save Settings → Sites, the list goes to `settings/project.yaml`, and `sites` in the config is not used any more.** Look there first:

```yaml
# settings/project.yaml
sites:
  - locale: en
    prefix: ""
  - locale: de
    prefix: /de
```

A language that was deleted in the admin is in `deleted_sites` of the same file for 30 days. Its content files stay, but nobody sees them.

### Add a language

1. If `settings/project.yaml` has `sites`, add the language there (or in the admin: Settings → Sites). If not, add it in `snaga.config.ts`.
2. Add translated files. Nothing appears in the new language before that: an entry without its own live file has no page there.
3. Start with parents: `about.de.yaml` before `team.de.yaml`, see [collections.md](collections.md#treeyaml).

## Translated entries

The same key, another locale: `content/blog/first-post.en.yaml` and `content/blog/first-post.de.yaml`.

```yaml
# content/pages/about.en.yaml
title: About
slug: about
intro: Tell who you are.
template: page
```

```yaml
# content/pages/about.de.yaml
title: Über uns
slug: ueber-uns
intro: Erzähle, wer ihr seid.
```

- A translation needs only what differs. The smallest one is a file with `title`.
- An entry can exist in a translation without an origin version. Then there is nothing to inherit.
- `slug` with `ü` or other letters works, it is encoded in the address. Plain `a-z 0-9 -` is safer.
- Every locale has its own live file and draft, and is published on its own.

## Inheritance

For each field of a translation the site shows:

1. the value of the translation, if it is not empty;
2. else the value of the **live** origin file. A draft of the origin does not count.

Empty means missing, `''`, `[]`, an empty rich text or a group with only empty values. So a translation cannot say “nothing here” while the origin has a value. A toggle `false` is a value.

Groups and repeaters are taken whole, not field by field. `entry.inherited` lists the handles that came from the origin. Pictures that are inherited get the `alt` of the file in the language of the page.

Relations follow the language by themselves: `cms.findEntries`, `cms.findLink` and `cms.findMenu` give the target in the locale of the page, and leave it out when it is not published there.

## Pages of the Visual Editor

A translation of a `visual_editor` field has three forms:

- nothing: the page of the origin as it is;
- `by-element`: the layout of the origin with own texts and styles, by the `id` of the element. Use this to translate;
- a list of elements: a layout of its own, which does not follow the origin any more. Missing texts stay empty; only properties that are not translated come from the element with the same id.

```yaml
editor:
  by-element:
    offer-title:
      props:
        text: Was wir tun
    offer-button:
      props:
        label: Schreib uns
```

`by-element` is the only key of the map, and each element can have only `props` and `styles`. It shows nothing when the origin is not published. Ids are in the origin file, see [compositions.md](compositions.md).

## Fields that are not translated

`localizable: false` in a blueprint: people edit the field in the origin only, and every language shows that value.

```yaml
fields:
  - { handle: date, type: date, localizable: false }
```

- Use it for dates, prices, SKUs, coordinates and switches.
- A value of such a field in a translation file is ignored. The admin refuses it: `Date is the same in all locales. Edit it in EN`.
- It works only at the top level, not inside groups and repeaters.
- With `localizable: false` on `slug` all languages have the slug of the origin.
- `template` and `layout` are never localizable: write them in the origin file.

## translated_from

The CMS keeps this key in translations, in terms, global sets and menus. It has the value of the origin that each field was translated from, and the admin marks the field as outdated when the origin changed since.

```yaml
# content/blog/first-post.de.yaml
title: Erster Beitrag
slug: erster-beitrag
translated_from:
  slug: first-post
  title: First post
```

Do not write it by hand. A file without it works, and the CMS starts to follow the fields on the next save. When you update a translation by hand after a change in the origin, the mark can stay until a person confirms it in the admin.

## Other files

| Files                                         | Languages                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `globals/<set>/<locale>.yaml`                 | One file for each, inheritance as in entries                           |
| `navigation/<menu>/<locale>.yaml`             | Labels in each, the tree only in the origin, see [navigation.md](navigation.md) |
| `taxonomies/<t>/terms/<key>.yaml`             | All languages in one file, as maps by locale                           |
| `assets/**/<file>.yaml`                       | `alt`, `title`, `description` as maps by locale                        |
| `forms/<handle>/form.yaml`                    | **Not translated.** Make one form for each language, see [forms.md](forms.md#languages) |

## On the site

- `cms.findSite(url.pathname)` gives `{ locale, home }`, also on a 404 page. Use `home` for the logo link, never `prefix`: a language can have a domain.
- `entry.locale` is for `<article lang={…}>` and for asking menus and global sets.
- Links to the other languages: `(await cms.findMetadata(entry)).alternates`, a list of `{ locale, href }` with the published versions. Fall back to the home page of the language.
- Do not import `sites` from the config in new code when people can change languages in the admin: on the server `cms.config.sites` has the current list.
- `<html lang>` stands in `src/app.html` and is the same for all pages. Put `lang={entry.locale}` on the element around the content.
- Texts of your own components (“Read more”) are not in the CMS. Put them in a global set or in a map by locale in the code.
