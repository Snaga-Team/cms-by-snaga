# Button

The built-in `button` does the job: `/example-button`. It needs no code and no registration. It has a label, a link, the variants `primary` and `secondary`, icons, a badge and styles. It is always a link: for an action in the browser write a component with `<button type="button">`.

Out of the box both variants look the same. This example gives them the look of the site.

## 1. Component

[Button.svelte](src/lib/components/Button.svelte) takes the values of the built-in element:

```svelte
<a
	href={link?.href}
	target={link?.target}
	rel={link?.rel}
	class={['button', variant, styles.root]}
>
	<span class={styles.label}>{label}</span>
</a>
```

## 2. Registration

None. `snaga.config.ts` stays as it is: a built-in handle in it stops the server.

## 3. Composition

`const components = { button: Button };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>). The name of a built-in element replaces its look on every page that this route shows.

## 4. YAML

[example-button.en.yaml](content/pages/example-button.en.yaml) is the same with and without the component:

```yaml
- id: button-page
  component: button
  props:
    label: About us
    link:
      - entry: pages/about
    variant: primary
```

Other links: `url: https://…`, `url: mailto:…`, `url: "#part"`, `asset: <id>`, and `new_tab: true` next to them.

## 5. Check

`pnpm cms validate`, then open `/example-button`: a filled button, one with an icon, one with a dashed border.

## Traps

- `link` is an object: `{ href, label, target, rel }`. `<a {...link}>` would also write `label` as an attribute.
- `link` is missing while its page is not published. A link to a page by `entry` follows its address and the language, `url: /about` does not.
- A replaced element has to render all its slots: `leading_icon`, `trailing_icon`, `badge`.
- For one other border use `styles` in YAML. Borders are set by side: `border-top-style`, not `border-style`.
