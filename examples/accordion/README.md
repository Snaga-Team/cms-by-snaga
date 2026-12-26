# Accordion

There is no built-in accordion, so this one is two components: `/example-accordion`. The items are elements of their own, and an answer can have anything inside. For questions with plain text a `repeater` field in one component is simpler.

## 1. Components

[Accordion.svelte](src/lib/components/Accordion.svelte) and [AccordionItem.svelte](src/lib/components/AccordionItem.svelte). The browser opens and closes `<details>`, so it works without JavaScript and from the keyboard. Items with the same `name` close each other:

```svelte
<details class={[styles.root, { editing }]} name={group?.()} {open}>
	<summary class={styles.title}><span>{title}</span></summary>
	<div class={['content', styles.content]}>{@render children()}</div>
</details>
```

## 2. Registration

[snaga.config.ts](snaga.config.ts). Each names the other:

```ts
accordion: {
	fields: [{ handle: 'single', type: 'toggle' }],
	slots: { children: { label: 'Items', accepts: ['accordion_item'] } },
},
accordion_item: {
	parents: ['accordion'],
	fields: [
		{ handle: 'title', type: 'text', required: true },
		{ handle: 'open', type: 'toggle' },
	],
	slots: { children: { label: 'Answer' } },
},
```

## 3. Composition

`const components = { accordion: Accordion, accordion_item: AccordionItem };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>). Both are needed.

## 4. YAML

[example-accordion.en.yaml](content/pages/example-accordion.en.yaml):

```yaml
- id: faq
  component: accordion
  props:
    single: true
  slots:
    children:
      - id: faq-time
        component: accordion_item
        props:
          title: How long does it take?
          open: true
        slots:
          children:
            - id: faq-time-text
              component: paragraph
```

## 5. Check

`pnpm cms validate`, then open `/example-accordion`: opening the second answer closes the first.

## Traps

- `editing` is true in the visual editor. Show closed content then, or nobody can choose it.
- The parent cannot pass props to its items: they come as `children`. Use the context of Svelte.
- The name of the group comes from `$props.id()`, so two accordions on a page do not close each other.
- With `single`, give `open: true` to one item only.
