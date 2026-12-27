# Configuration

Every key of `snaga.config.ts` and every environment variable that the CMS reads.

## `snaga.config.ts`

```ts
import { defineConfig } from '@snaga/cms';

export default defineConfig({
	name: 'My site',
	sites: [
		{ locale: 'en', prefix: '' },
		{ locale: 'de', prefix: '/de' },
	],
});
```

The config is checked when `createCms` runs, so a mistake also stops the build. It is code: after a change restart `pnpm dev`; in production build and restart. The CMS never writes this file.

| Key | Required | What it is |
| --- | --- | --- |
| `name` | yes | Name of the project in the admin and in emails. Settings can override it |
| `sites` | yes | Languages of the site, at least one |
| `components` | no | Your components for the visual editor, see [components](components.md) |
| `theme` | no | Variables and rules of the design, see [theme](theme.md) |
| `disks` | no | Other places for files, besides the site folder |
| `consent` | no | Name of the cookie consent tool |
| `schemas` | no | More schema.org types for the SEO section |

## `sites`

| Key | Value |
| --- | --- |
| `locale` | `en` or `en-GB`: two small letters, then an optional region in capitals |
| `prefix` | `''` or `/de`. Small letters, digits and `-`, no slash at the end |
| `domain` | Optional, for a language on a domain of its own: `https://studio.fr` |

- The first site is the **origin**: other languages take missing values from it. See [localization](localization.md).
- A site with a `domain` has the prefix `''`. The first site has no `domain`: its address is `ORIGIN`.
- A prefix cannot start with `/admin`, `/_app` or `/_assets`.

**Trap.** After somebody saves Settings → Sites, the list is stored in `sites` of `settings/project.yaml`, and `sites` in the config is not used any more. If a language you added does not appear, look there.

Errors: `Duplicate locale`, `Duplicate prefix`, `The domain of the first site is ORIGIN`, `A site with a domain has no prefix`, `Use an address such as https://studio.fr`.

For forms on a separate domain, add it to `csrf.trustedOrigins` of SvelteKit in `vite.config.ts`.

## `disks`

```ts
disks: {
	media: { driver: 'local', title: 'Media', path: 'media' },
	archive: {
		driver: 's3',
		title: 'Archive',
		bucket: 'my-archive',
		region: 'eu-central-1',
		prefix: 'site',
	},
},
```

- A handle has small letters, digits and `_`, and starts with a letter. `site` is taken: it is the site folder.
- `local`: `path` starts from the site folder.
- `s3`: `bucket` is required. `endpoint` is for storage compatible with S3, such as MinIO. `region` is `us-east-1` by default. `prefix` is a folder in the bucket.
- Keys are never in the config. For the disk `archive` set `DISK_ARCHIVE_KEY` and `DISK_ARCHIVE_SECRET`. Without them the start fails: `The disk archive needs DISK_ARCHIVE_KEY and DISK_ARCHIVE_SECRET, see .env.example`.
- Under Docker, also list these variables in `environment` of `compose.yaml`.

A container of assets then chooses its disk, see [assets](assets.md).

## `consent`

`consent: 'Cookiebot'` tells the CMS that the site has a consent tool and calls `setConsent` from `@snaga/cms/site`. Without it, Settings warn that scripts which need consent never start. See [server-api](server-api.md#snagacmssite).

## `schemas`

```ts
schemas: {
	Recipe: {
		properties: {
			name: { label: 'Name', kind: 'text', required: true },
			image: { label: 'Picture', kind: 'image', suggest: ['@image'] },
			'author.name': { label: 'Author', kind: 'person' },
		},
		nested: { author: 'Person' },
	},
},
```

- `kind`: `text`, `person`, `date`, `number`, `image` or `url`.
- `required`: `true`, `false` or `'group'`. `suggest`: handles of fields to offer first; `@description`, `@image` and `@modified` are values that every entry has.
- A property has at most one dot. Give the type of every nested object in `nested`, or: ``Give the type of every nested object in `nested` ``.
- Article, Product, Person, Event, Organization, WebSite and BreadcrumbList are built in and cannot be redefined.
- Which field fills which property is chosen in the SEO section of the admin.

## Environment variables

`.env` is for one machine and never goes to Git. Start from `.env.example`.

### Main

| Variable | What it does |
| --- | --- |
| `ORIGIN` | Public address, such as `https://example.com`. In development `http://localhost:5173` by default: on another port set it too, or links to other languages lead to 5173. Needed for email and single sign-on |
| `SNAGA_SECRET` | At least 32 random characters: `openssl rand -hex 32`. Required in production. Encrypts two-factor secrets, so do not change it on a working site |
| `SNAGA_INDEXING` | `on` or `off`. `off` hides the site from search engines: use it on staging |
| `SNAGA_DEMO` | `on` or `off`. `on` opens the admin to everybody without sign-in, only to look. Never on a real site: visitors see its drafts. See [demo.md](demo.md) |
| `SNAGA_DEMO_URL` | Where the link in the strip above a demo leads |

### Email

| Variable | What it does |
| --- | --- |
| `SMTP_URL` | `smtp://user:password@smtp.example.com:587` or `smtps://…` |
| `SMTP_FROM` | The address that emails come from. Required together with `SMTP_URL` |

Without them invitations and notifications about forms are not sent. If the admin says "Set up email" though `.env` is filled in, the process did not get the variables: see below, then restart.

### Single sign-on (OpenID Connect)

`SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET`: all three together. `SSO_NAME` is the text on the button. Give the provider this address: `<ORIGIN>/admin/api/auth/callback/sso`.

### Git

`GIT_BRANCH`, `GIT_TOKEN` and `GIT_USERNAME` (by default `x-access-token`) are for the Git section of the admin. The CMS commits and pushes only when a person presses the button.

### Disks

`DISK_<HANDLE>_KEY` and `DISK_<HANDLE>_SECRET`, see [`disks`](#disks).

### Behind a proxy

| Variable | What it does |
| --- | --- |
| `ADDRESS_HEADER` | Header with the address of the visitor, such as `X-Forwarded-For`. Without it all visitors share one limit for sign-in, forms and search |
| `HOST_HEADER` | Header with the domain the visitor opened. By default `host` |
| `BODY_SIZE_LIMIT` | Largest request. For uploads set `100M` |

`ADDRESS_HEADER` and `BODY_SIZE_LIMIT` belong to `@sveltejs/adapter-node`. `SNAGA_PORT`, `SNAGA_UID` and `SNAGA_GID` are read only by `compose.yaml`.

## How `.env` is loaded

- **Development.** The script of the site does it. Plain `vite dev` does not pass `.env` to the CMS:

  ```json
  "dev": "node --env-file-if-exists=.env node_modules/vite/bin/vite.js dev"
  ```

- **Docker.** Compose reads `.env` and passes only the variables listed under `environment` in `compose.yaml`. Add others there, such as `HOST_HEADER` or `DISK_ARCHIVE_KEY`.
- **`node build` by hand** does not read `.env`. Use `node --env-file=.env build`.

Variables are read at the start: restart after a change.
