# Theme

Design variables, fonts, classes and looks of components: where they are defined and how the site uses them.

## Variables in the config

```ts
// snaga.config.ts
theme: {
	variables: {
		ink: { label: 'Ink', group: 'colors', value: '#1c1c1a', dark: '#f4f4f0' },
		paper: { group: 'colors', value: '#ffffff', dark: '#1c1c1a' },
		gap: { group: 'spacing', value: '16px' },
	},
	policies: { colors: 'strict' },
},
```

| Key | What it is |
| --- | --- |
| handle | Small letters, digits and `_`, up to 60. In CSS it is `--snaga-<handle>` |
| `label` | Name in the editor |
| `group` | `colors`, `typography`, `spacing`, `radius` or `shadows` |
| `value` | A CSS value that fits the group |
| `dark` | Optional value for the dark scheme |

A value that does not fit stops the start: `Variable “gap”: “red” is not a value for spacing`.

### Policies

How free designers are in the editor, for each group. `preferred` is the default.

| Policy | What it means |
| --- | --- |
| `strict` | Only variables: `… takes only a variable of the theme on this site`. Values that exist stay |
| `preferred` | Variables first, other values are possible |
| `free` | No preference |

| Group | Properties |
| --- | --- |
| `colors` | `color`, `background-color`, `border-*-color`, `outline-color` |
| `typography` | `font-family`, `font-weight`, `font-size`, `line-height`, `letter-spacing` |
| `spacing` | `padding-*`, `margin-*`, `row-gap`, `column-gap` |
| `radius` | `border-*-radius` |
| `shadows` | `box-shadow`, `text-shadow` |

## On the site

Once, in the outer layout:

```ts
// src/routes/(site)/+layout.server.ts
export const load: LayoutServerLoad = async () => ({ theme: await cms.findTheme() });
```

```svelte
<!-- src/routes/(site)/+layout.svelte -->
<script lang="ts">
	import { Theme } from '@snaga/cms/site';

	let { data, children } = $props();
</script>

<Theme value={data.theme} />
{@render children()}
```

`<Theme>` puts this in the page:

```css
:root {
	--snaga-ink: #1c1c1a;
	--snaga-gap: 16px;
}
@media (prefers-color-scheme: dark) {
	:root {
		--snaga-ink: #f4f4f0;
	}
}
```

In CSS of the site: `color: var(--snaga-ink)`. Without `<Theme>` the variables have no value. Dark values follow the system of the visitor; there is no switch by a class.

In `styles` of an element a variable must be the whole value: `color: var(--snaga-ink)`. `calc(var(--snaga-gap) * 2)` does not work there; in `<style>` of a component it does.

## Files in `styles/`

The admin writes them, and they can be edited by hand. Each can have a draft, `<handle>.draft.yaml`.

### Variables: `styles/variables/<handle>.yaml`

A new one:

```yaml
# styles/variables/brand.yaml
title: Brand
group: colors
value: "#c0471a"
dark: "#ff8a5c"
```

Quote colors: in YAML a `#` after a space starts a comment.

Another value for a variable of the config needs only the value:

```yaml
# styles/variables/ink.yaml
value: "#222222"
```

**Trap.** This file wins over the config. If a new value in `snaga.config.ts` does nothing, look here. A `dark` value of the config is not used either once this file exists: repeat it here.

### Fonts

A font is a variable of the group `typography` with files from [assets](assets.md):

```yaml
# styles/variables/body_font.yaml
title: Body font
group: typography
font:
  files:
    - asset: 0f3c9a1b2d4e
      weight: "300 700"
      style: normal
  fallback: sans-serif
```

- `asset` is the id of a WOFF2 file. Up to 40 files.
- `weight` is one weight or a range of a variable font. `style`: `normal` or `italic`.
- `fallback`: `sans-serif`, `serif` or `monospace`.
- Use it as `font-family: var(--snaga-body_font)`.
- A font cannot come from a web address. A font connected in CSS of the site works as usual, but the CMS does not know it.

### Classes: `styles/classes/<handle>.yaml`

```yaml
# styles/classes/eyebrow.yaml
title: Eyebrow
styles:
  desktop:
    default:
      letter-spacing: 0.08em
  mobile:
    default:
      font-size: 12px
```

Breakpoint → state → property, **without** the level of a part: the part is chosen where the class is used.

```yaml
classes:
  root: [eyebrow]
```

The handle is not a class name in HTML. `class="eyebrow"` in Svelte does nothing.

### Looks of components: `styles/components/<component>.yaml`

The look of every element of one kind:

```yaml
# styles/components/button.yaml
styles:
  root:
    desktop:
      default:
        border-top-left-radius: 8px
      hover:
        opacity: "0.8"
```

Here the part is needed. `page_body.yaml` is the look of all pages.

## Rules for styles

- Properties, breakpoints, states and values are the same as in [compositions](compositions.md#styles): long names only, unknown ones are ignored without an error.
- Pictures from assets cannot be in classes or looks of components, only in `styles` of an element.
- Order, weak to strong: CSS of the site → look of the component → classes, a later one is stronger → `styles` of the element. CSS of the site cannot win by an ordinary selector.
- A component of the site is styled only if it uses `class={styles.root}`, see [components](components.md).

## Before you remove one

Search for it first: `grep -rn "snaga-brand\|eyebrow" content templates sections styles src`. Publishing a page that uses a missing one is refused: `The class “x” is gone`, `The class “x” is not published yet`, `The variable “x” is gone`.
