<script lang="ts">
	import type { SeoPreview } from '../../server/seo/seo-preview.ts';
	import Alert from '../ui/Alert.svelte';
	import CodeBlock from '../ui/CodeBlock.svelte';

	/** Structured data of one page, the same as on the site. */
	let { found }: { found: Pick<SeoPreview, 'schemas' | 'gaps' | 'address'> } = $props();
	const lost = $derived(found.gaps.filter(({ isRequired }) => isRequired));
	const partial = $derived(found.gaps.filter(({ isRequired }) => !isRequired));
</script>

<div class="flex flex-col gap-4">
	{#if lost.length > 0}
		<Alert variant="warning" title="Not on this page">
			{#each lost as { type, label } (`${type} ${label}`)}
				<p>{type} needs a value for {label}.</p>
			{/each}
		</Alert>
	{/if}
	{#if partial.length > 0}
		<Alert variant="warning" title="Incomplete on this page">
			{#each partial as { type, label } (`${type} ${label}`)}
				<p>{type} has no value for {label}, so what depends on it is left out.</p>
			{/each}
		</Alert>
	{/if}
	{#each found.schemas as schema, index (index)}
		<CodeBlock name="{schema['@type']}.json" text={JSON.stringify(schema, null, 2)} />
	{:else}
		{#if lost.length === 0}
			<p class="text-muted-foreground">
				{found.address
					? 'This page has no structured data.'
					: 'Publish a page to see its structured data.'}
			</p>
		{/if}
	{/each}
</div>
