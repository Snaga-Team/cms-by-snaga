# Architecture

How a site and `@snaga/cms` fit together: the files a site needs, the way of a request, and what is stored where.

## The model

- The site is an ordinary SvelteKit 3 project. The CMS is a package in it, not a separate service: one Node process serves the site, the admin at `/admin` and the API of the admin.
- Content, blueprints, templates and settings are YAML files in the site folder. There is no content database.
- Private data (accounts, sessions, form submissions) is in SQLite in `data/`.
- The package ships its source, and Vite of the site builds it.

Requirements: Node 26 or later, pnpm, SvelteKit 3, Svelte 5, Tailwind 4 and `sharp` in `dependencies` of the site. SvelteKit 3 has no `svelte.config.js`; the configuration is in `vite.config.ts`. Instead of `$lib` use `#lib/*` from `imports` in `package.json`.

## Files that connect the CMS

| File | What it does |
| --- | --- |
| `snaga.config.ts` | Languages, components, theme, disks. See [configuration](configuration.md) |
| `vite.config.ts` | Plugins `tailwindcss()`, `sveltekit({ adapter: adapter() })`, and `optimizeDeps: { exclude: ['@snaga/cms'] }` |
| `src/lib/server/cms.ts` | `export const cms = createCms(config)`, once for the whole site |
| `src/hooks.server.ts` | `init` and `handle` of the CMS |
| `src/routes/admin/[...path]/` | The admin, three short files |
| `src/routes/(site)/+layout.server.ts`, `+layout.svelte` | Menus, theme, scripts, preview |
| `src/routes/(site)/[...path]/` | Every page of the site |

```ts
// src/lib/server/cms.ts
import { createCms } from '@snaga/cms/server';
import config from '../../../snaga.config.ts';

export const cms = createCms(config);
```

```ts
// src/hooks.server.ts
import { cms } from '#lib/server/cms.ts';

export const init = cms.init;
export const handle = cms.handle;
```

```ts
// src/routes/admin/[...path]/+page.ts
export const ssr = false;
```

```ts
// src/routes/admin/[...path]/+page.server.ts
import { cms } from '#lib/server/cms.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => cms.loadAdmin(event);
```

`+page.svelte` of the admin renders `<Admin {...data} />` from `@snaga/cms/admin`. Leave these files as they are: the admin is not customised in the site.

## The page route

```ts
// src/routes/(site)/[...path]/+page.server.ts
import { error } from '@sveltejs/kit';
import { cms } from '#lib/server/cms.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const entry = await cms.findLiveEntry(url.pathname);
	if (!entry) error(404, 'Page not found');
	return {
		locale: entry.locale,
		title: entry.data.title,
		metadata: await cms.findMetadata(entry),
		layout: await cms.findLayout(entry), // undefined without a template
		body: await cms.findComposition(entry, 'editor'),
	};
};
```

```svelte
<!-- src/routes/(site)/[...path]/+page.svelte -->
<Metadata value={data.metadata} />
<article lang={data.locale}>
	{#if data.layout}
		<Composition value={data.layout} {components} />
	{:else}
		<h1 data-snaga-field="title">{data.title}</h1>
		<Composition value={data.body} {components} />
	{/if}
</article>
```

`layout` already contains the body. Never render both. See [templates](templates.md) and [server-api](server-api.md).

## The way of a request

`cms.handle` works in this order:

1. Settings in `settings/project.yaml` are read again if the file changed.
2. A malformed address gets 400.
3. `/_assets/…` serves pictures and files that live content uses.
4. `/admin/api/…` is the API of the admin. `/admin/…` checks the session.
5. A form sent by a visitor is accepted. It is posted to the address of the page itself.
6. `?snaga-preview=…` turns on preview, if the person may see it.
7. `/robots.txt` and `/sitemap.xml` are answered.
8. Redirects from `seo/redirects.yaml` work.
9. SvelteKit gets everything else: the routes of the site.

So the site must not have routes of its own at `/admin` or `/_assets`. An ordinary route such as `src/routes/(site)/about/+page.svelte` wins over `[...path]`, and then the entry with this address is not shown.

## Folders

The CMS writes these. An agent may edit them too; they belong in Git:

| Folder | What is in it |
| --- | --- |
| `collections/`, `blueprints/`, `fieldsets/` | [Collections](collections.md), [blueprints](blueprints.md) |
| `content/<collection>/<key>.<locale>.yaml` | Entries, see [content](content.md) |
| `content/pages/tree.yaml` | The tree of pages |
| `taxonomies/`, `globals/`, `navigation/`, `forms/` | See [content](content.md), [navigation](navigation.md), [forms](forms.md) |
| `templates/`, `sections/` | [Templates and shared sections](templates.md) |
| `styles/` | Variables, classes, looks of components, see [theme](theme.md) |
| `assets/` | Files and their descriptions, see [assets](assets.md) |
| `seo/`, `settings/`, `roles/` | Redirects, settings of the project, roles |

Code, which the CMS never writes: `src/`, `snaga.config.ts`, `vite.config.ts`.

`<area>/.deleted/` holds deleted things for 30 days, and `assets/.versions/` holds earlier files. Do not edit either.

### `data/`: never in Git

`snaga.db` holds accounts, sessions, invitations, unsaved work, form submissions and the log. `search.db` is the index of the site search. `images/` holds resized pictures. `import/` and `import-wordpress/` hold uploaded files of the import, for seven days at most. Back the folder up separately. Do not edit or commit it, and do not delete it on a real site.

## Draft and live

- `about.en.yaml` is live, `about.en.draft.yaml` is the draft. Publishing puts the draft in place of the live file.
- Visitors never get a draft: the site reads live files only.
- Classes, variables, templates, sections and globals have drafts in the same way. A form has none.
- Unsaved work of people in the editor is in `data/snaga.db` and in memory, not in YAML. It gets to the draft on **Save draft**.
- Before a write the CMS compares the version of the file, so a change made by hand is not overwritten silently: the person in the editor sees a conflict.

If you edit a live file that also has a draft, publishing the draft later replaces your change. Look for `*.draft.yaml` first.

## Preview

The editor shows the real address of the page in a frame with `?snaga-preview=<collection>/<key>.<locale>`. For a person with the right to view the entry, `findLiveEntry` then returns the unsaved version. For anyone else the parameter does nothing.

The site needs two things: `<Preview />` from `@snaga/cms/preview` in the layout, and `data-snaga-field="title"` on own markup that shows a field. A path works too: `data-snaga-field="slides.0.image"`. Elements inside `<Composition>` need no attributes.

## When a change is picked up

| Change | Development | Production |
| --- | --- | --- |
| Any YAML file | By itself, reload the page. Up to a second | The same, no restart |
| `src/` | By itself | `vite build` and restart |
| `snaga.config.ts` | Restart `pnpm dev` | `vite build` and restart |
| `.env` | Restart | Restart |

A broken entry file is skipped with a line in the log, as if it was not there. A broken collection, blueprint or fieldset stops the site and the admin with `Invalid file <path>` and the reason. Run `pnpm cms validate` after every edit, see [cli](cli.md).

## First start

Without accounts, `/admin` opens the setup. The code for it is printed in the terminal:

```
There are no accounts yet. Open http://localhost:5173/admin and create the administrator with this code: …
```

## Docker

1. `cp .env.example .env`, then set `ORIGIN` and `SNAGA_SECRET`.
2. `docker compose up -d --build`

- The image has only the build. The site folder is mounted at `/site`, so content stays on the server.
- The user of the container (`SNAGA_UID`, `SNAGA_GID`) must own the folder.
- Run exactly one container. Several copies or a serverless platform will not work: files, SQLite and joint editing need one process.
- Put a reverse proxy with HTTPS in front of it. If languages have domains of their own, it must pass `Host`.
- After a change in code or in `snaga.config.ts`, build again. Content needs no build.
