<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Described in `snaga.config.ts`. */
	interface Props {
		/** A select always gives a string. */
		count?: '2' | '3' | '4';
		children: Snippet;
		styles: { root?: string };
	}
	let { count = '2', children, styles }: Props = $props();
</script>

<div class={['columns', styles.root]} style:--count={count}>{@render children()}</div>

<style>
	.columns {
		display: grid;
		gap: var(--snaga-gap);
	}
	/* The same width as the breakpoint `tablet` of the visual editor. */
	@media (min-width: 768px) {
		.columns {
			grid-template-columns: repeat(var(--count), minmax(0, 1fr));
		}
	}
</style>
