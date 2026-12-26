<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SiteNode } from './composition.ts';

	/** In the place of an element that could not render. It tries again when the element has changed. */
	interface Props {
		node: SiteNode;
		reset: () => void;
		children: Snippet;
	}
	let { node, reset, children }: Props = $props();
	let failed: SiteNode | undefined;
	$effect(() => {
		if (failed && failed !== node) reset();
		failed = node;
	});
</script>

{@render children()}
