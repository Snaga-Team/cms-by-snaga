# Changelog

## 0.3.1

A public demo of a site, and coding agents build pages with less reading and writing.

- `pnpm cms page` shows and changes elements of a page in a short form, less than half of the YAML. It saves with the checks of the admin, as a draft or, with `--live`, at once.
- `pnpm cms shot` takes pictures of a page at several widths. It needs Chrome or Chromium.
- Fixed: the preview of a menu with a broken tree is refused instead of failing the page.
- `SNAGA_DEMO=on` opens the admin to everybody without sign-in, only to look: for a public demo of a site. Nothing changes without it. See `docs/demo.md`.
- The repositories moved to `Snaga-Team` on GitHub. The old addresses still lead there.

When you update:

- Nothing has to change. To let agents use the new commands, copy `.agents/skills/snaga-create-page`, `.agents/skills/snaga-build-landing` and the section Pages of `AGENTS.md` from the template of a site. Its `styles/classes` are a start for a site without classes.

## 0.3.0

Coding agents can work on a site on their own.

- The package has documents for its own version: start with `AGENTS.md`. Working examples are in `examples`.
- `pnpm cms validate` checks every file of the site as the CMS does before it publishes. `inspect`, `routes`, `components`, `fields`, `schema` and `doctor` answer questions about the site. All take `--json`.
- Fixed: the site search stopped taking in changes after a while. The index catches up by itself after the update.

When you update:

- Add the script `"cms": "node node_modules/@snaga/cms/bin/cms.mjs"` to `package.json`.
- For `.env` in development, use `"dev": "node --env-file-if-exists=.env node_modules/vite/bin/vite.js dev"`. Vite alone does not pass it to the CMS.

## 0.2.0

Lists of entries, search for visitors, and the look of the site in one place.

- Collection List shows published entries of a collection. Build the card once and fill it from the fields of each entry.
- A list can have pages, a filter by terms and its own empty state.
- Visitors can search the site: a search field and a page of results, both built in the visual editor.
- The new section Theme edits the variables of the site next to a real page. The preview can be hidden.
- Publish all shows all drafts of variables and publishes them together, so visitors see either the old theme or the new one.
- Assets accept WOFF2 fonts, and a variable of the theme can hold them. Visitors get them from your site, with no font CDN.
- A catalog shows every component in the look of the site: its values, slots, width and theme. A link opens the same for a colleague.
- Components of the site can have a `description` and `examples` in `snaga.config.ts`.
- The admin opens in development with an ad blocker on, and its first page loads much faster there.

When you update:

- To use fonts, create a container in Assets that allows WOFF2. The site needs `<Theme>` in its layout; the site template has it.
- Behind a reverse proxy, set `ADDRESS_HEADER`. Without it all visitors share one limit on searches, as they do on sign-in and forms.

## 0.1.1

A better visual editor, and more for components of the site.

- The inspector is reworked: classes as badges, grid, flex and spacing set by eye, and names of variables instead of their values.
- The page itself can be chosen and styled, on one page, in a template or on the whole site.
- New elements stand in a grid with groups that fold, and the left panel changes its width.
- Empty containers are visible on the canvas, new texts are typed at once, and an image without a picture has a place.
- The name of the chosen element lists its parents.
- Components of the site can have an `icon`, name their `parents`, and learn from the prop `editing` that the page is being edited.
- “Wrap in” offers only what fits.
- `pnpm dlx github:Snaga-Team/cms-by-snaga my-site` creates a new site.
- Import and Addons say that they come later.

When you update:

- Add `optimizeDeps: { exclude: ['@snaga/cms'] }` to `vite.config.ts`, or forms can fail in development.
- A field of a component can no longer have the handle `editing`. The server says so at the start.

## 0.1.0

The first release.

- Visual editor on the real site, with drafts, review, publishing and editing together.
- Content in YAML files: collections, blueprints, globals, navigation, taxonomies, templates.
- Sites in several languages with inherited translations.
- Assets on the server or on S3, with image sizes and crops.
- Forms with stored submissions and email notifications.
- SEO, redirects and structured data.
- Users, roles, groups, passkeys, two-factor sign-in and single sign-on.
- Commit and push from the admin.
