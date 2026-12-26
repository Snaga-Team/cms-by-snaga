<script lang="ts" module>
	/** Items ask for the name that they share. Undefined: each one opens on its own. */
	export const GROUP = Symbol('accordion');
</script>

<script lang="ts">
	import { setContext, type Snippet } from 'svelte';

	/** Described in `snaga.config.ts`. */
	interface Props {
		/** Opening one item closes the others. */
		single?: boolean;
		/** The items: each is an element of its own. */
		children: Snippet;
		styles: { root?: string };
	}
	let { single = false, children, styles }: Props = $props();

	const id = $props.id();
	setContext(GROUP, () => (single ? id : undefined));
</script>

<div class={['accordion', styles.root]}>{@render children()}</div>

<style>
	.accordion {
		border-top: 1px solid var(--snaga-ink);
	}
</style>
