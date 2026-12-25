<script lang="ts">
	import type { Component } from 'svelte';
	import type { SiteComposition } from './composition.ts';
	import Element from './Element.svelte';

	/** Puts the elements of a page into the markup of the site, with nothing around them. */
	interface Props {
		/** What `cms.findComposition` or `cms.findLayout` has found. */
		value: SiteComposition | undefined;
		/**
		 * How the components of the site look, by handle. One named as a built-in element replaces it:
		 * it gets the same values.
		 *
		 * A component gets its values as props, `children` with the elements of that slot, the snippet
		 * `slot` for the others, `{@render slot('badge')}`, and `slots` with the names of those that have
		 * something. `styles` has a class for each part described in `snaga.config.ts`: without
		 * `class={styles.root}` in the component the styles of people do nothing.
		 */
		// Each component has props of its own.
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		components?: Record<string, Component<any>>;
	}
	let { value, components = {} }: Props = $props();
</script>

<svelte:head>
	{#if value?.css}{@html `<style>${value.css}</style>`}{/if}
</svelte:head>

{#each value?.nodes ?? [] as node (node.id)}
	<Element {node} {components} />
{/each}
