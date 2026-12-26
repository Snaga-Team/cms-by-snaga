<script lang="ts">
	import type { Component } from 'svelte';
	import { PAGE_BODY_ID } from '../composition.ts';
	import { BODY_MARK, DEMO_MARK } from '../preview/messages.ts';
	import { partMark, ROOT } from '../styles.ts';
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
		 *
		 * `editing` is true while the page is edited in the CMS and a click chooses an element. Show
		 * then what a visitor has to open first, such as a closed answer, or nobody can choose it.
		 */
		// Each component has props of its own.
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		components?: Record<string, Component<any>>;
	}
	let { value, components = {} }: Props = $props();

	/** The header and the rest of the page stay in it, because only the site knows what they are. */
	const alone = `body *:not(:has([${DEMO_MARK}]), [${DEMO_MARK}], [${DEMO_MARK}] *) { display: none !important; }`;

	const mark = $derived(value?.mark);
	$effect(() => {
		if (mark === undefined) return;
		const { body } = document;
		const name = partMark(PAGE_BODY_ID, ROOT);
		body.classList.add(name);
		body.setAttribute(BODY_MARK, `${mark}.${PAGE_BODY_ID}`);
		return () => {
			body.classList.remove(name);
			body.removeAttribute(BODY_MARK);
		};
	});
</script>

<svelte:head>
	{#if value?.css}{@html `<style>${value.css}</style>`}{/if}
	{#if value?.isDemo}{@html `<style>${alone}</style>`}{/if}
</svelte:head>

{#snippet elements()}
	{#each value?.nodes ?? [] as node (node.id)}
		<Element {node} {components} />
	{/each}
{/snippet}
{#if value?.isDemo}
	<div {...{ [DEMO_MARK]: '' }} style="display: contents">{@render elements()}</div>
{:else}
	{@render elements()}
{/if}
