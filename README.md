# CMS by Snaga

A CMS for [SvelteKit](https://svelte.dev/docs/kit) sites, with a visual editor that works on the real pages. Content is stored in YAML files next to the code, so it can live in Git. Accounts, drafts under review and form submissions are stored in SQLite.

This is an early version: anything can change between releases. Read the [changelog](CHANGELOG.md) before an update.

## Requirements

- Node 26 or newer, pnpm and Git.
- SvelteKit 3 with `@sveltejs/adapter-node`, Svelte 5 and Tailwind CSS 4.
- One permanent Node process. Serverless hosting and several copies of the server do not work.

## Start a new site

```sh
pnpm dlx github:Snaga-Team/cms-by-snaga my-site
cd my-site
pnpm install
pnpm dev
```

This makes a small site with two pages and a blog, in two languages, ready for Docker. Open <http://localhost:5173/admin> and create the administrator with the code from the terminal. The CMS is a dependency of the site, so an update does not touch your content and code.

The site comes from [snaga-site-template](https://github.com/Snaga-Team/snaga-site-template). On GitHub you can also press **Use this template** there.

## Add to an existing site

```sh
pnpm add github:Snaga-Team/cms-by-snaga#v0.3.1 sharp
```

SvelteKit takes no routes from a package, so the site has a few thin files.

`vite.config.ts`:

```ts
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// Tailwind builds the styles of the admin. The site does not have to use it.
export default defineConfig({
	plugins: [tailwindcss(), sveltekit({ adapter: adapter() })],
	// The CMS comes as source: Vite must not bundle it in advance, as it does with other packages.
	optimizeDeps: { exclude: ['@snaga/cms'] },
});
```

`snaga.config.ts`:

```ts
import { defineConfig } from '@snaga/cms';

export default defineConfig({
	name: 'My site',
	sites: [{ locale: 'en', prefix: '' }],
});
```

`src/lib/server/cms.ts`:

```ts
import { createCms } from '@snaga/cms/server';
import config from '../../../snaga.config.ts';

export const cms = createCms(config);
```

`src/hooks.server.ts`:

```ts
import { cms } from './lib/server/cms.ts';

export const init = cms.init;
export const handle = cms.handle;
```

`src/routes/admin/[...path]/+page.ts`:

```ts
export const ssr = false;
```

`src/routes/admin/[...path]/+page.server.ts`:

```ts
import { cms } from '../../../lib/server/cms.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => cms.loadAdmin(event);
```

`src/routes/admin/[...path]/+page.svelte`:

```svelte
<script lang="ts">
	import { Admin } from '@snaga/cms/admin';

	let { data } = $props();
</script>

<Admin {...data} />
```

The pages of the site ask `cms` for content, for example `cms.findLiveEntry(url.pathname)`, and show it with the components from `@snaga/cms/site`.

## Settings of the server

| Variable | |
|---|---|
| `ORIGIN` | Public address of the site, exactly as in the browser |
| `SNAGA_SECRET` | Signs sessions, at least 32 random characters |
| `SMTP_URL`, `SMTP_FROM` | Mail server and sender. Without them no email is sent |

After the first start open `/admin`. The form asks for a code: the server prints it in its terminal or log when that page is first opened. Every start gives a new code.

Never commit the `data` folder of the site: it has accounts, sessions and submissions.

In development the CMS sees `.env` only when Node reads it: `"dev": "node --env-file-if-exists=.env node_modules/vite/bin/vite.js dev"`.

## Documents and commands

[docs](docs/architecture.md) explains every part of a site, [examples](examples) has components and pages that work. [AGENTS.md](AGENTS.md) is the place where coding agents start. All of it is in the package too, so a site has the documents of its own version.

Add a script to `package.json` of the site:

```json
"cms": "node node_modules/@snaga/cms/bin/cms.mjs"
```

`pnpm cms validate` checks all content, blueprints and templates. [Other commands](docs/cli.md) show addresses, fields and components.

## Updates

1. Copy the `data` folder. Going back to an older version does not bring the old database back.
2. Install the new version by its tag, as above.
3. Build the site and restart the server.

## License

[MIT](LICENSE)
