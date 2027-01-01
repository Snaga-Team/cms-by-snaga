# Server API

Everything that `createCms` returns and everything that the package exports.

```ts
import { createCms } from '@snaga/cms/server';
import config from '../../../snaga.config.ts';

export const cms = createCms(config);
```

`createCms(config, root = process.cwd())`: `root` is the site folder. Call it once and only in server code.

All methods read **live** content only. In preview they give a person with the right the version from the editor. All return promises, except `findSite`, `richText` and `loadAdmin`.

## Pages

### `findLiveEntry(pathname): Promise<LiveEntry | undefined>`

The entry at this address, in any collection with a `route` and in any language. `undefined`: there is none, it is not published, or `?page=` is out of range. Answer 404.

```ts
const entry = await cms.findLiveEntry(url.pathname);
if (!entry) error(404, 'Page not found');
entry.collection; // 'pages'
entry.key; // 'about', the name of the file
entry.locale; // 'en'
entry.data.title; // values as they are in the file, unknown types
```

`entry.data` has raw values: a link is `[{ entry: 'pages/about' }]`, a picture is an id. Use the methods below to get something to show. `entry.inherited` lists the fields taken from the origin language.

### `findLayout(entry): Promise<SiteComposition | undefined>`

The template of the entry with its body inside. `undefined` without a template. See [templates](templates.md).

### `findComposition(entry, field): Promise<SiteComposition>`

A `visual_editor` field for `<Composition>`. An empty field gives `{ nodes: [] }`.

### `findMetadata(entry): Promise<SiteMetadata>`

Title, description, social picture, canonical address, languages and schemas for `<Metadata>`. Takes a term page too.

### `findTerm(pathname): Promise<SiteTermPage | undefined>`

The page of a term of a taxonomy, with `entries: { title, address }[]`. Ask for it when there is no entry:

```ts
const entry = await cms.findLiveEntry(url.pathname);
if (!entry) {
	const term = await cms.findTerm(url.pathname);
	if (!term) error(404, 'Page not found');
	return { term, metadata: await cms.findMetadata(term) };
}
```

## Fields of an entry

`field` is a handle or a path: `cover`, `billing.logo`, `slides.0.image`. The first argument is an entry, a global set, or an item of a menu.

| Method | Returns | Field |
| --- | --- | --- |
| `findImages(entry, field)` | `SiteImage[]` | `assets` |
| `findFiles(entry, field)` | `SiteFile[]` | `assets` |
| `findLink(entry, field)` | `SiteLink \| undefined` | `link` |
| `findEntries(entry, field)` | `SiteEntry[]` | `entries` |
| `findTerms(entry, field)` | `SiteTerm[]` | `taxonomy` |
| `findPeople(entry, field)` | `{ name }[]` | `users` |
| `findForms(entry, field)` | `SiteForm[]` | `forms` |
| `richText(entry, field)` | `string`, not a promise | `rich_text` |

What is empty, removed or not published is left out: a list can be empty, a link `undefined`.

```ts
const [cover] = await cms.findImages(entry, 'cover');
return { cover, text: cms.richText(entry, 'text') };
```

```svelte
{#if data.cover}
	{@const { src, srcset, width, height, alt, style } = data.cover}
	<img {src} {srcset} {width} {height} {alt} {style} sizes="100vw" data-snaga-field="cover" />
{/if}
{@html data.text}
```

`richText` gives safe HTML made from a document, so `{@html}` is fine here. Its pictures come only with values from the methods of `cms`: a value that you read from a file or rebuilt yourself is shown without them. Do not use it for other fields.

## Whole site

| Method | Returns |
| --- | --- |
| `findSite(pathname)` | `{ locale, home }` of the language at this address. Not a promise |
| `findMenu(handle, locale)` | `SiteMenu`, or `undefined` if there is none. See [navigation](navigation.md) |
| `findGlobal(handle, locale)` | `LiveGlobal`, or `undefined`: `{ locale, data, inherited }`. See [content](content.md) |
| `findTheme()` | `SiteTheme` for `<Theme>`. See [theme](theme.md) |
| `findScripts(pathname)` | `SiteScripts` for `<Scripts>`: scripts from Settings. Empty in preview |

```ts
// src/routes/(site)/+layout.server.ts
import { cms } from '#lib/server/cms.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ url }) => {
	const site = cms.findSite(url.pathname);
	return {
		site,
		menu: await cms.findMenu('primary', site.locale),
		theme: await cms.findTheme(),
		scripts: await cms.findScripts(url.pathname),
	};
};
```

## Search

`search({ query, locale, page = 1, limit = 10 }): Promise<SiteSearch>`. `limit` is up to 100.

```ts
const found = await cms.search({ query: url.searchParams.get('q') ?? '', locale: 'en' });
```

- `status`: `found`, `preparing` (the index is being built) or `limited` (too many requests).
- `results`: `{ entry, title, address, excerpt }[]`. `excerpt` is `{ text, isMatch }[]`: put matches in `<mark>`.
- `total`, `page`, `pages`, `query`.

Without code, use the element `search`, see [compositions](compositions.md#site-search).

## Connecting

| Member | Where |
| --- | --- |
| `init` | `src/hooks.server.ts`. Opens the database, checks disks, prints the setup code |
| `handle` | `src/hooks.server.ts`. The admin, files, forms, preview, redirects, `robots.txt`, `sitemap.xml` |
| `loadAdmin(event)` | `load` of `src/routes/admin/[...path]/+page.server.ts` |
| `config` | The checked config |

With a hook of your own, put the CMS first: `export const handle = sequence(cms.handle, mine);`

## Types

All are exported from `@snaga/cms/server`.

| Type | Fields |
| --- | --- |
| `LiveEntry` | `collection`, `key`, `locale`, `data`, `inherited` |
| `SiteEntry` | `LiveEntry` and `address`, `undefined` without a `route` |
| `SiteImage` | `src`, `srcset`, `width`, `height`, `alt`, `style?`. Add `sizes` yourself |
| `SiteFile` | `href`, `name`, `size` |
| `SiteLink` | `href`, `label`, `target?`, `rel?` |
| `SiteTerm` | `taxonomy`, `title`, `slug`, `address`, `texts` |
| `SiteTermPage` | `SiteTerm` and `locale`, `entries` |
| `SiteMenu` | `handle`, `locale`, `items` |
| `SiteMenuItem` | `label`, `href`, `items`, and values of its own fields in `data` |
| `SiteForm` | For `<Form>`: `id`, `title`, `fields`, `values`, `errors`, `message`, `sent` and more |

## Exports of the package

### `@snaga/cms`

`defineConfig` and the types `SnagaConfig`, `ComponentConfig`, `SlotConfig`, `ThemeConfig`, `DiskConfig`, `SchemaConfig`. For `snaga.config.ts`.

### `@snaga/cms/server`

`createCms` and the types above. Server code only; in a component use `import type`.

### `@snaga/cms/site`

| Export | Props |
| --- | --- |
| `Composition` | `value` from `findComposition` or `findLayout`, `components`: handle → Svelte component |
| `Metadata` | `value` from `findMetadata` |
| `Theme` | `value` from `findTheme` |
| `Scripts` | `value` from `findScripts` |
| `Form` | `value`: a `SiteForm`, `submit?`: text of the button, `success?`, `next?`, `styles?`. See [forms](forms.md) |
| `setConsent` | A function: `setConsent({ functional, analytics, marketing })` |

Call `setConsent` on every load of a page, when the consent tool knows the answer. Scripts of the allowed kinds then start. From a script that is not a module:

```js
window.snagaConsent = { analytics: true };
window.dispatchEvent(new Event('snaga:consent'));
```

### `@snaga/cms/preview`

`Preview`: put `<Preview />` in the layout of the site. It connects the page to the editor, and does nothing for visitors.

### `@snaga/cms/admin`

`Admin`: only for `src/routes/admin/[...path]/+page.svelte`.
