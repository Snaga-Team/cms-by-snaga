<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Described in `snaga.config.ts`. */
	interface Props {
		label?: string;
		/** The default of the config is only for new elements in the editor, so it is here too. */
		tone?: 'plain' | 'strong';
		/** Elements of the slot `children`. */
		children: Snippet;
		styles: { root?: string };
	}
	let { label, tone = 'plain', children, styles }: Props = $props();
</script>

<section aria-label={label} class={['panel', tone, styles.root]}>{@render children()}</section>

<style>
	.panel {
		padding: var(--snaga-gap);
		border: 1px solid var(--snaga-ink);
	}
	.strong {
		background: var(--snaga-ink);
		color: var(--snaga-paper);
	}
	/* The elements inside are not of this component, so its styles need :global. */
	.panel > :global(:first-child) {
		margin-top: 0;
	}
	.panel > :global(:last-child) {
		margin-bottom: 0;
	}
</style>
