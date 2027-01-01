# Changelog

## 0.4.0

Move an old site to Snaga CMS: from WordPress, from a table, or with a coding agent.

- **Tools → Import** brings entries of another site into drafts, step by step. It checks everything before it writes, and the live site changes only when you publish.
- WordPress: upload its export file. Posts, pages with their tree and blocks, custom types and fields, categories, tags, menus, pictures and redirects from old addresses move. Choose what goes where, and create collections and fields that are missing on the way.
- CSV: one file for one collection and language, with a template to fill in.
- Preview an entry before the import, field by field and on a page of your site.
- A report says what moved, what needs attention and what stayed behind. An import can be undone for 30 days.
- The theme, comments and users of WordPress do not move. A block that the CMS does not know stays in the draft as a placeholder, and the draft cannot be published until it is gone.
- `pnpm cms import` does the same for coding agents. An agent can also rebuild the design of the old site. See `docs/import.md`.
- Pictures in formatted text, with their own alternative text and caption.
- New element Anchor: a place on a page for links such as `/pricing#faq`.
- A double click renames a layer in the visual editor.
- An assets field can take files of any container.
- Preview addresses, SEO and the checks of a page are much faster on a site with thousands of entries.

When you update:

- Pictures in formatted text come as `<figure><img><figcaption>`. Give `figure` its margins in your CSS. To keep pictures out of a field, list what it allows in `allow`.
- Administrators can import at once. Others need the right to manage Import in their role, and to create entries in the collection.
- An import writes `imports/` in the folder of the site. Commit it: the CMS needs it to skip what has already moved and to undo.
- To let agents import, copy `.agents/skills/snaga-import` and its line in `AGENTS.md` from the template of a site. The script `cms` has to be in `package.json`, see 0.3.0.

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
