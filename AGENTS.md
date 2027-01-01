# CMS by Snaga for coding agents

You are in `node_modules/@snaga/cms`, the CMS that a site uses. Read this when you work on **the site**. Never change files of this package: the next install takes them away.

The documents here belong to exactly this version. Open only the one you need.

## How it works, in short

- Content, structure and settings are YAML files in the folder of the site. People change the same files in `/admin`, so read a file again right before you change it.
- `content/<collection>/<key>.<locale>.yaml` is live: visitors see it as soon as it is saved. `<key>.<locale>.draft.yaml` is a draft that only the admin shows.
- A blueprint says which fields an entry has. Pages of the visual editor are lists of elements in a field of type `visual_editor`.
- Svelte components of the site are described in `snaga.config.ts` and passed to `<Composition>`.
- `data/` has accounts, sessions, form submissions and private data. Do not read, change or commit it.

## Look at the site first

Run in the folder of the site. Every command takes `--json`, and only `page put`, `page remove`, `page new` and `import` write. See [docs/cli.md](docs/cli.md).

| Question | Command |
|---|---|
| What is there? | `pnpm cms inspect` |
| Which file is behind an address? | `pnpm cms routes` |
| Which fields can an entry have? | `pnpm cms fields blog` |
| Which elements can a page have, with which properties? | `pnpm cms components`, `pnpm cms components button` |
| Which keys can a file or a field have? | `pnpm cms schema collection`, `pnpm cms schema assets` |
| What can I build a page from, with which classes and pictures? | `pnpm cms page kit` |
| What stands on a page? | `pnpm cms page outline home`, `pnpm cms page show home <id>` |
| How does the page look? | `pnpm cms shot /pricing` |
| How do I bring entries of another site? | `pnpm cms import` |
| Is my change right? | `pnpm cms validate` |
| Why does it not start? | `pnpm cms doctor` |

If the site has no `cms` script: `node node_modules/@snaga/cms/bin/cms.mjs validate`.

## Documents

| Task | Read |
|---|---|
| How a site and the CMS fit together, folders, drafts, deployment | [docs/architecture.md](docs/architecture.md) |
| `snaga.config.ts` and environment variables | [docs/configuration.md](docs/configuration.md) |
| Collections, routes, the tree of pages, taxonomies | [docs/collections.md](docs/collections.md) |
| Fields of entries: tabs, sections, conditions, fieldsets | [docs/blueprints.md](docs/blueprints.md) |
| Every type of field, its value in YAML and how the site reads it | [docs/fields.md](docs/fields.md) |
| Files of entries, drafts, rich text | [docs/content.md](docs/content.md) |
| Entries from a table, WordPress or another site | [docs/import.md](docs/import.md) |
| Languages and translations | [docs/localization.md](docs/localization.md) |
| Menus and global sets | [docs/navigation.md](docs/navigation.md) |
| Templates and shared sections | [docs/templates.md](docs/templates.md) |
| Elements of a page in YAML, built-in elements, lists of entries | [docs/compositions.md](docs/compositions.md) |
| Svelte components for the visual editor | [docs/components.md](docs/components.md) |
| Properties filled from fields of an entry | [docs/bindings.md](docs/bindings.md) |
| Pictures and files | [docs/assets.md](docs/assets.md) |
| Forms and submissions | [docs/forms.md](docs/forms.md) |
| Variables, classes, fonts | [docs/theme.md](docs/theme.md) |
| A public demo: the admin open to everybody, only to look | [docs/demo.md](docs/demo.md) |
| `cms.find…` and everything else the package exports | [docs/server-api.md](docs/server-api.md) |

Working examples, from the component to the YAML: [examples](examples/README.md).

## Rules

1. Look for a built-in element before you write a component: `pnpm cms components`.
2. Do not open a file with an `editor` whole and do not write its YAML by hand: `pnpm cms page` shows and takes elements in a [short form](docs/compositions.md#short-form), less than half the size.
3. Take names of fields, elements and settings from the commands above, never from memory.
4. For a change that a person has to approve, write a draft. Change a live file only when you were asked to.
5. The key in a file name never changes. The address comes from `slug`.
6. Colors, fonts and sizes come from the theme: `var(--snaga-ink)`.
7. Give every picture an alternative text.
8. After a change run `pnpm cms validate`, `pnpm check` and `pnpm build`, then open the page.

## Traps

- A live file is published without any check. If the entry also has a draft, change both, or the next publication in the admin takes your change back.
- Quote ids and special texts in YAML: `"5e1234567890"` is a number without quotes, `"#c0471a"` is a comment.
- Links to entries and files are lists, even when only one is allowed: `[{ entry: blog/first-post }]`, `[{ asset: k3x9 }]`.
- `sites` in `settings/project.yaml` takes the place of `sites` in `snaga.config.ts`.
- An entry has no page in a language without a live file of its own.
- Never write `author` and `translated_from`: the CMS does.
- A changed `slug` or `tree.yaml` makes no redirect. The admin offers one.
- `/_assets/…` answers only for files that live content uses. Do not write such addresses by hand.
- Forms have no drafts: a saved form is live.
- `default` of a field fills new elements in the admin only. In a file you write by hand give the value: a `spacer` without `height` is not there.
- Styles take single properties: `padding-top`, not `padding`.
- `findLayout` has the content of the entry in it already. Do not show both.
- Never change the `id` of an element that is there: translations of its texts are tied to it.
