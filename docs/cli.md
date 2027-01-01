# Command line

`pnpm cms <command>` answers questions about the site, checks its files and changes elements of its pages. Only `page put`, `page remove`, `page new` and `import` write. Only `import` opens `data/`, and only `shot` needs a running site.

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
| `page …` | Elements of a page in a short form, see [below](#page) |
| `import …` | Entries of another site into drafts, see [import](import.md) |
| `shot <address>` | Pictures of a page of the running site, see [below](#shot) |

The owner of fields is `blog`, or with the area when two have the same name: `collections/blog`, `taxonomies/categories`, `globals/contacts`, `navigation/primary`, `fieldsets/address`.

## Output

Plain text for people, `--json` for programs. JSON goes to the standard output, so with `pnpm` use `pnpm --silent cms inspect --json | jq .collections`.

The exit code is 1 when `validate` or `doctor` finds an error, and when a command cannot answer. Then the JSON is `{ "error": "…" }`. Warnings alone end with 0.

## page

Files with an `editor` are long. These commands show and take the same elements in the [short form](compositions.md#short-form).

| Command | What it does |
|---|---|
| `page kit [word]` | Classes with their CSS, components with their fields, variables, shared sections, pictures. With a word: only what has it in its name |
| `page outline <page> [id] [depth]` | A line for each element: id, component, classes, name, start of its text. The depth is 3 |
| `page show <page> <id>…` | Elements with everything inside |
| `page put <page> <file>` | Adds elements at the end. Then `replace <id>`, `before <id>`, `after <id>` or `into <id>` with `--slot <name>` |
| `page remove <page> <id>…` | Removes elements |
| `page new <page> <file>` | Creates an entry from its fields and `editor`. `--parent <key>` puts a page under another one. For a key that exists in another language it is a translation |

`<page>` is `home`, `home.de`, `blog/first-post`, `templates/page`, `sections/cta/dark` or the path of the file. Without a language it is the original one. `<file>` is a path, or `-` for the standard input. Where there is a draft, `outline` and `show` show the draft.

- They save as the admin does, with its checks. A mistake changes no file.
- They write a **draft**, and a person publishes it. `--live` publishes at once: use it only when the person asked for it.
- When there is a draft that is not published, they stop: it can be the work of a person. `--draft` goes on with it. With `--live` too, everything in the draft goes live.
- `show` begins with `# seen: <id> <mark>`. Leave the line in the text that you put back: when the element has changed since, `put … replace` stops.
- Everything outside of the elements that you name stays as it is.
- A translation usually has only texts of its own, by element: [localization](localization.md). These commands do not change them.

## shot

```sh
pnpm cms shot /pricing
pnpm cms shot /pricing --widths 1440,800,390 --part 2 --scheme dark
```

Takes a picture for each width and prints its path, with errors of the page and how far something stands out to the right. A long page is folded into columns, and no picture is larger than 1500 px, so that a model can read it.

`--part` is a CSS selector or the number of a section in `<main>`. `--base` is the address of the site, `http://localhost:5173` without it. It needs Chrome or Chromium: `CHROME` is the path when it is not found. A draft has no address of its own: ask the person for a link from Share in the admin and give it in quotes.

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
