# Grid

The built-in `grid` does the job: `/example-grid`. It has two columns until its styles say something else:

```yaml
- id: steps
  component: grid
  styles:
    root:
      desktop:
        default:
          grid-template-columns: repeat(3, minmax(0, 1fr))
          column-gap: var(--snaga-gap)
          row-gap: var(--snaga-gap)
      mobile:
        default:
          grid-template-columns: minmax(0, 1fr)
  slots:
    children:
      - id: step-measure
        component: div
```

A component is worth it when people should choose only the number of columns, and not write CSS. Here it is `columns`.

## 1. Component

[Columns.svelte](src/lib/components/Columns.svelte):

```svelte
<div class={['columns', styles.root]} style:--count={count}>{@render children()}</div>
```

## 2. Registration

[snaga.config.ts](snaga.config.ts). The slot takes only what makes a column, and a new element starts with two:

```ts
columns: {
	fields: [{ handle: 'count', type: 'select', options: [/* 2, 3, 4 */], default: '2' }],
	slots: {
		children: {
			accepts: ['div', 'link_block'],
			min: 2,
			defaults: [{ component: 'div' }, { component: 'div' }],
		},
	},
	styles: { root: 'Root' },
},
```

## 3. Composition

`const components = { columns: Columns };` in [+page.svelte](<src/routes/(site)/[...path]/+page.svelte>).

## 4. YAML

[example-grid.en.yaml](content/pages/example-grid.en.yaml):

```yaml
- id: contacts
  component: columns
  props:
    count: "2"
  slots:
    children:
      - id: contact-orders
        component: div
```

## 5. Check

`pnpm cms validate`, then open `/example-grid`: three columns and two, one column each on a phone.

## Traps

- `desktop` in styles is the base for every width, `tablet` is below 1024 px and `mobile` below 768 px. Without a value for `mobile` a phone gets all columns.
- `gap` is not a style property here. Use `column-gap` and `row-gap`.
- `defaults` are for the editor. In YAML write the columns yourself, at least `min` of them.
- The component cannot wrap each child: it gets them all as one `children`.
