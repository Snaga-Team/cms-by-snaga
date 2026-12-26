# Changelog

## 0.1.1

A better visual editor, and more for components of the site.

- The inspector is reworked: classes as badges, grid, flex and spacing set by eye, and names of variables instead of their values.
- The page itself can be chosen and styled, on one page, in a template or on the whole site.
- New elements stand in a grid with groups that fold, and the left panel changes its width.
- Empty containers are visible on the canvas, new texts are typed at once, and an image without a picture has a place.
- The name of the chosen element lists its parents.
- Components of the site can have an `icon`, name their `parents`, and learn from the prop `editing` that the page is being edited.
- “Wrap in” offers only what fits.
- `pnpm dlx github:KolpakovK/cms-by-snaga my-site` creates a new site.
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
