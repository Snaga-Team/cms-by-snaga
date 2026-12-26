# Landing in two languages

`/example-landing` and `/de/beispiel-landing`. It is made of built-in elements only, so there is no Svelte component, nothing in `snaga.config.ts` and no change of `+page.svelte`: steps 1 to 3 are empty.

The languages are in `sites` of `snaga.config.ts`. The template of a site has `en` and `de`, and the first one is the original:

```ts
sites: [
	{ locale: 'en', prefix: '' },
	{ locale: 'de', prefix: '/de' },
],
```

## 4. YAML

[The original](content/pages/example-landing.en.yaml) has the layout. Its title and text come from the fields of the page:

```yaml
template: landing
editor:
  - id: start
    component: section
    slots:
      children:
        - id: start-title
          component: heading
          props:
            level: "1"
          bind:
            text:
              entry: title
```

[The translation](content/pages/example-landing.de.yaml) has only its texts, by the `id` of the element. The layout stays in one place:

```yaml
title: Reparatur für alte Möbel
slug: beispiel-landing
editor:
  by-element:
    start-button:
      props:
        label: Wer wir sind
```

Everything that is not there comes from the original: the link of the button too. It names a page by `entry`, so in German it leads to `/de/ueber-uns`.

## 5. Check

`pnpm cms validate`, then open both addresses. Look for texts of the other language: a missing translation is not an error, the original is shown.

## Traps

- A page without a file for a language is not on the site in that language. An empty field takes the value of the original.
- An `id` in `by-element` that the original does not have is ignored. Do not rename elements after the translation.
- A list of elements in the `editor` of a translation makes a layout of its own. It does not follow the original any more.
- `template` is written only in the original.
- The template [landing](templates/landing/default.yaml) has only `body`, because the page brings its own `h1`.
- `Header.svelte` of the site switches between the languages by `metadata.alternates`. Nothing to do for a new page.
