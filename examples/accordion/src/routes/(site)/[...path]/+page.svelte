<script lang="ts">
	import { Composition, Metadata } from '@snaga/cms/site';
	import Accordion from '#lib/components/Accordion.svelte';
	import AccordionItem from '#lib/components/AccordionItem.svelte';

	let { data } = $props();

	/** Svelte components for the visual editor. Describe their fields in snaga.config.ts. */
	const components = { accordion: Accordion, accordion_item: AccordionItem };
</script>

<Metadata value={data.metadata} />

<article lang={data.locale}>
	{#if data.layout}
		<Composition value={data.layout} {components} />
	{:else}
		<h1 data-snaga-field="title">{data.title}</h1>
		{#if data.intro}<p data-snaga-field="intro">{data.intro}</p>{/if}
		<Composition value={data.body} {components} />
	{/if}
</article>
