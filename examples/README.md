# Examples

Each folder is one finished example: only the files that a site gets or changes, whole, at their real paths. Every example was made for a fresh site from the template of Snaga CMS and has a page of its own, so the home page stays as it is.

| Folder | Page | What it shows |
|---|---|---|
| [hero](hero/README.md) | `/example-hero` | A component with a picture, a slot and a title bound to the page. A template without a title |
| [button](button/README.md) | `/example-button` | The built-in button, and how to replace the look of a built-in element |
| [container](container/README.md) | `/example-container` | Width with the built-in Container. A panel with children |
| [grid](grid/README.md) | `/example-grid` | The built-in Grid on wide and narrow screens. A component with a fixed choice |
| [card](card/README.md) | `/example-card` | A card without code and a card component |
| [accordion](accordion/README.md) | `/example-accordion` | Two components, one only inside the other |
| [gallery](gallery/README.md) | `/example-gallery` | A field with several pictures. Files that a picture needs |
| [contact-form](contact-form/README.md) | `/example-contact` | A form file and the built-in Form |
| [blog-list](blog-list/README.md) | `/example-blog` | Collection List, bindings to an entry, dates, pages of a list |
| [product-page](product-page/README.md) | `/products/desk-lamp`, `/example-products` | A new collection with a route, a blueprint and a template |
| [multilingual-landing](multilingual-landing/README.md) | `/example-landing`, `/de/beispiel-landing` | One layout in two languages, from built-in elements |

## Apply one

To a fresh site, from its folder. The README of the example stays out, or it would replace the one of the site:

```sh
tar -C node_modules/@snaga/cms/examples/hero --exclude=./README.md -c . | tar -x
pnpm cms validate
pnpm dev
```

`pnpm cms` needs the script `"cms": "node node_modules/@snaga/cms/bin/cms.mjs"` in `package.json`, see [the docs](../docs/cli.md).

To a site with its own changes, do not copy over these three files. Merge them:

| File | What to add |
|---|---|
| `snaga.config.ts` | The entries of `components` |
| `src/routes/(site)/[...path]/+page.svelte` | The imports and the entries of `components` |
| `content/pages/tree.yaml` | One line `- page: <key>`. The key is the name of the file without the language |

The same goes for two examples in one site. The other files have names of their own, apart from the pictures and `templates/landing`, which are the same in every example that has them. `blog-list` changes the blueprint and the posts of the template.

Restart `pnpm dev` after a change of `snaga.config.ts`: components are read when the server starts.

## The chain

1. A Svelte component in `src/lib/components`. It gets the values of its fields as props, and `children`, `slot`, `slots`, `styles` and `editing` from the CMS.
2. Its handle and fields in `components` of `snaga.config.ts`.
3. The same handle in the object that `+page.svelte` gives to `<Composition {components}>`.
4. An element with `component: <handle>` in the `editor` of a page.
5. `pnpm cms validate`, `pnpm check` and the page in the browser.

Look among the built-in elements first (`pnpm cms components`). Most pages need no code at all.

## Traps of all examples

- Without step 3 the element is simply missing on the site. The editor says that the component is no longer registered.
- `default` of a field is only for a new element in the editor. An element written in YAML without the value gets `undefined`, so the component has its own default.
- Props can be missing: a draft has empty fields, and a link has no address while its page is not published.
- Every `id` is unique on the page and stays the same: translations find their element by it.
- `select` takes text: `level: "2"`, not `level: 2`.
- Links, pictures, forms and collections are lists, even one: `link: [{ entry: pages/about }]`.
- Styles go `part → width → state → property`. `desktop` is for all widths, `mobile` changes only what it names. A misspelled property does nothing: `pnpm cms validate` warns about it.
- A new page needs no draft: `<key>.<locale>.yaml` is live at once, `<key>.<locale>.draft.yaml` is not on the site.
