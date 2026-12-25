<script lang="ts">
	import type { SharedTab } from './seo-form.svelte.ts';
	import TabLinks from '../ui/TabLinks.svelte';

	interface Props {
		current: SharedTab | 'collections' | 'redirects';
		/** Tabs with something that is not saved. */
		edited?: ReadonlySet<string> | undefined;
	}
	let { current, edited }: Props = $props();
	const tabs = [
		{ value: 'general', label: 'General', href: '/admin/seo' },
		{ value: 'collections', label: 'Collections', href: '/admin/seo/collections' },
		{ value: 'social', label: 'Social sharing', href: '/admin/seo/social' },
		{ value: 'indexing', label: 'Indexing', href: '/admin/seo/indexing' },
		{ value: 'redirects', label: 'Redirects', href: '/admin/seo/redirects' },
		{ value: 'structured-data', label: 'Structured data', href: '/admin/seo/structured-data' },
	];
</script>

<TabLinks label="SEO settings" {tabs} {current} row>
	{#snippet after(value)}
		{#if edited?.has(value)}
			<span class="ml-1" aria-hidden="true">·</span><span class="sr-only">, unsaved changes</span>
		{/if}
	{/snippet}
</TabLinks>
