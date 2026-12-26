# Container

The built-in elements do the job: `/example-container`. `section` gives space above and below, `container` gives width, `div`, `row` and `column` hold things together. Their look comes from styles, without code:

```yaml
- id: delivery-container
  component: container
  styles:
    root:
      desktop:
        default:
          max-width: 32rem
  slots:
    children:
      - id: delivery-title
        component: heading
```

A component is worth it when the container means something or offers a fixed choice. Here it is `panel`: a named part of the page in one of two tones.

## 1. Component

[Panel.svelte](src/lib/components/Panel.svelte):

```svelte
<section aria-label={label} class={['panel', tone, styles.root]}>{@render children()}</section>
```

## 2. Registration

[snaga.config.ts](snaga.config.ts):

```ts
panel: {
	fields: [
		{ handle: 'label', type: 'text', required: true },
		{ handle: 'tone', type: 'select', options: [/* plain, strong */], default: 'plain' },
	],
	slots: { children: { label: 'Content' } },
	styles: { root: 'Root' },
},
```

## 3. Composition

`const components = { panel: Panel };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>).

## 4. YAML

[example-container.en.yaml](content/pages/example-container.en.yaml):

```yaml
- id: hours
  component: panel
  props:
    label: Holiday hours
    tone: strong
  slots:
    children:
      - id: hours-title
        component: heading
```

## 5. Check

`pnpm cms validate`, then open `/example-container`: a narrow column and a dark panel.

## Traps

- Without `slots: { children: … }` in the config the component takes no elements.
- Elements inside belong to the CMS, so scoped CSS does not reach them. Write `.panel > :global(:first-child)`.
- Without `class={styles.root}` the styles that people give in the editor do nothing.
- A theme variable has to be the whole value: `padding-top: var(--snaga-gap)`. `calc(2 * var(--snaga-gap))` is only for CSS of the site.
