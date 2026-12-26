# Command line

`pnpm cms <command>` answers questions about the site and checks its files. It never writes, needs no running server and does not open `data/`.

The site has it as a script in `package.json`. Add it when it is missing:

```json
"cms": "node node_modules/@snaga/cms/bin/cms.mjs"
```

Run it in the folder of the site, next to `snaga.config.ts`. It reads `.env` when there is one.

| Command | Answer |
|---|---|
| `validate` | Every problem in the files of the site |
| `inspect` | Languages, collections, taxonomies, menus, global sets, templates, sections, forms, containers, components, variables |
| `routes` | Public addresses with the files behind them. No drafts |
| `components [name]` | Built-in and own elements of the visual editor. With a name: its fields, slots and parts for styles |
| `fields [owner]` | Without a name: everything that has a blueprint. With one: all fields, also those that the CMS adds, such as SEO |
| `schema [kind]` | Without a name: kinds of files and types of fields. With one: its JSON Schema |
| `doctor` | Versions, the files that connect the CMS, environment variables, Git |

The owner of fields is `blog`, or with the area when two have the same name: `collections/blog`, `taxonomies/categories`, `globals/contacts`, `navigation/primary`, `fieldsets/address`.

## Output

Plain text for people, `--json` for programs. JSON goes to the standard output, so with `pnpm` use `pnpm --silent cms inspect --json | jq .collections`.

The exit code is 1 when `validate` or `doctor` finds an error, and when a command cannot answer. Then the JSON is `{ "error": "…" }`. Warnings alone end with 0.

## validate

```json
{
	"ok": false,
	"errors": 1,
	"warnings": 0,
	"problems": [
		{
			"severity": "error",
			"file": "content/pages/about.en.yaml",
			"path": "editor.k3x9.heading",
			"message": "Heading is required"
		}
	]
}
```

`path` is a field, or the id of an element and its property.

It makes the checks that the CMS makes before it publishes: YAML and names of files, blueprints, required and unique fields, links to entries, files, terms and forms that are gone, elements and their properties, bindings, templates, sections, styles, menus, addresses that two pages share, and languages.

- **Error**: a visitor sees a broken page or none, or the CMS cannot read the file.
- **Warning**: worth a look, such as a picture without alternative text or a style that the CMS does not know and leaves out. A draft that is not ready is a warning that starts with “To publish:”.

It does not see Svelte code: a component that is described but not passed to `<Composition>` is found by `doctor`, types by `pnpm check`. It says nothing about a value in a translation that `localizable: false` ignores. It does not look for files on S3 and does not call other sites.

## schema

The schemas are those that the CMS reads files with. Rules that are written in code, such as “the minimum is not greater than the maximum”, are not in JSON Schema: `validate` checks them. An entry has no schema of its own, because its fields come from the blueprint: use `fields`.
