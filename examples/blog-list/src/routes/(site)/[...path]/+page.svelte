<script lang="ts">
	import { Composition, Metadata } from '@snaga/cms/site';
	import PostCard from '#lib/components/PostCard.svelte';

	let { data } = $props();

	/** Svelte components for the visual editor. Describe their fields in snaga.config.ts. */
	const components = { post_card: PostCard };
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
