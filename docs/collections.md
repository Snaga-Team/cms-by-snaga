# Collections and taxonomies

This page covers `collections/*.yaml`, routes, the special collection `pages`, the page tree, and taxonomies with their terms.

All paths are from the site root. Fields of entries are in [blueprints.md](blueprints.md), entry files in [content.md](content.md).

## Collection file

One file for each collection: `collections/<handle>.yaml`. The file name is the handle: `^[a-z0-9_-]+$`. A file with another name is ignored without a message.

```yaml
# collections/blog.yaml
title: Blog
blueprint: article
route: /journal/{slug}
```

| Key         | Required | Value                                                                                                      |
| ----------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `title`     | yes      | Name in the admin                                                                                          |
| `blueprint` | yes      | File name without `.yaml` in `blueprints/collections/<handle>/`                                            |
| `route`     | no       | URL pattern: segments of `a-z 0-9 -`, then `/{slug}` at the end. Without it entries have no pages          |
| `template`  | no       | Handle of the template for its pages, see [templates.md](templates.md). Without it the site has own markup |
| `seo`       | no       | SEO of all its pages, see below                                                                            |

The schema is strict. An unknown key is an error: `Invalid file …/collections/blog.yaml` with `Unrecognized key`. A broken collection file, or a missing or broken blueprint of a collection with a route, stops **all** pages of the site, not only this collection. Run `pnpm cms validate` after every edit, see [cli.md](cli.md).

### Add a collection

1. `collections/<handle>.yaml`.
2. `blueprints/collections/<handle>/<blueprint>.yaml`. Without it: `Blueprint not found: <path>`.
3. Entries: `content/<handle>/<key>.<locale>.yaml`.
4. The catch-all route of the site already finds the new pages with `cms.findLiveEntry(url.pathname)`. No new SvelteKit route is needed.

There is one blueprint for a collection. Several files in the folder do not give several types of entries: only the one in `blueprint` is used.

## Routes

- Address = domain or prefix of the locale + route with the `slug` of the entry: `/de` + `/blog/{slug}` = `/de/blog/erster-beitrag`.
- The route is the same in all locales. Only the prefix and the slug differ.
- `/{slug}` is a valid route. `/{slug}/x`, `/{year}/{slug}` and `/blog` are not.
- An entry without `slug` has no page. A translation without `slug` uses the slug of the origin.
- Two entries must not have the same address. The admin refuses to publish the second one; files edited by hand are not stopped, and the site shows one of them.
- Without a route: `cms.findEntries` still returns entries (with `address: undefined`), and a Collection List still shows them. Use this for team members, testimonials, logos.

Changing a `route` or a `slug` by hand creates **no redirect**. The admin creates one in `seo/redirects.yaml` when a published address changes there.

## The collection `pages`

`pages` is special because of its name:

- It has no `route`: the address comes from the tree. A `route` in the file is ignored.
- The address is the slugs of all parents and of the page: `/services/web-design`.
- The home page has `slug: /`, and it stands at the top level of the tree.
- The slug of a page cannot contain another slash. Put the page under a parent instead.
- A page can choose its own template with the system key `template`, see [templates.md](templates.md).

### tree.yaml

```yaml
# content/pages/tree.yaml
- page: home
- page: about
  children:
    - page: team
    - page: careers
- page: contact
```

`page` is the **key** of the entry (the file name before the locale), not the slug and not the title. Only `page` and `children` are allowed. One tree is for all locales.

- A page that is not in the tree goes to the end of the top level.
- A key without files is ignored, and its children move to the top level.
- When a key stands twice, the first place counts.
- A page has an address in a locale only when every parent is published in the same locale. `team.de.yaml` under an `about` without `about.de.yaml` is not on the site.

The tree has no draft. An edit is live at once and changes addresses of all nested pages. A file that cannot be read counts as an empty tree: every page moves to the top level, so `/about/team` becomes `/team`.

## SEO of a collection

`seo` can stand in a collection and in a taxonomy. People edit it in the admin in the section SEO.

```yaml
# collections/blog.yaml
title: Blog
blueprint: article
route: /journal/{slug}
seo:
  title:
    en: "{title} — {site_name}"
  description: [intro, "@paragraph"]
  images: [cover]
  schema:
    type: Article
    map:
      headline: title
```

| Key                                                         | Value                                                                                         |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `fields`                                                    | `false`: entries have no SEO fields in the form                                               |
| `index`, `follow`                                           | `false` closes all pages to search engines, or the links on them                              |
| `title`                                                     | Template by locale. Variables: handles of fields, `{site_name}`                               |
| `description`                                               | List of field handles or `@paragraph` (first paragraph). The first one with a text is used    |
| `images`                                                    | List of field handles with pictures, for social networks                                      |
| `social_title`, `social_description`, `x_title`, `x_description` | Templates by locale                                                                      |
| `social_image`, `x_image`                                   | `[{ asset: <id> }]`                                                                           |
| `schema`                                                    | `type`: `Article`, `Product`, `Person`, `Event` or one of `schemas` in the config; `map`: property → source |

This object is loose: a wrong key gives no error and does nothing. The site shows the result through `cms.findMetadata`, see [server-api.md](server-api.md).

## Taxonomies

A taxonomy is a folder:

```text
taxonomies/categories/taxonomy.yaml
taxonomies/categories/terms/design.yaml
blueprints/taxonomies/categories.yaml
```

```yaml
# taxonomies/categories/taxonomy.yaml
title: Categories
route: /journal/category/{slug}
```

Keys: `title` (required), `route` (the same rule as above; without it terms have no pages), `seo`. The handle is the folder name: `^[a-z0-9_-]+$`, not `deleted`.

### Terms

One file is one term in **all** locales. There are no drafts: an edit is live at once.

```yaml
# taxonomies/categories/terms/design.yaml
title:
  en: Design
  de: Gestaltung
slug:
  en: design
  de: gestaltung
description:
  en: Design work and the thinking behind it
```

- The file name is the key: `^[a-z0-9-]+$`. The id of the term is `categories/design`. It stays when the slug changes, so do not rename the file.
- Every value is a map by locale, also with one language. `title: Design` breaks the file, and the site leaves the term out.
- A missing translation takes the text of the origin locale.
- Fields come from `blueprints/taxonomies/<handle>.yaml`. Use only `text` and `textarea`. `title` and `slug` are always there.
- The key `translated_from` belongs to the CMS. Do not write it.

Use terms in entries with a field of type `taxonomy`, see [fields.md](fields.md#taxonomy).

### Term pages

With a `route`, `cms.findTerm(pathname)` finds the term behind an address: `title`, `slug`, `address`, `texts` (all fields as text), `locale` and `entries` (published entries of this locale with the term, each with `title` and `address`). Call it when `cms.findLiveEntry` found nothing:

```ts
const entry = await cms.findLiveEntry(url.pathname);
if (!entry) {
	const term = await cms.findTerm(url.pathname);
	if (!term) error(404, 'Page not found');
	return { term, metadata: await cms.findMetadata(term) };
}
```
