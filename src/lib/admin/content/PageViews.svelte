<script lang="ts">
	import { page } from '$app/state';
	import TabLinks from '../ui/TabLinks.svelte';

	let { view }: { view: 'tree' | 'list' } = $props();

	/** The search stays, filters of the list mean nothing in the tree. */
	const link = (to: string) => {
		const next = new URLSearchParams(to && { view: to });
		const search = page.url.searchParams.get('search');
		if (search) next.set('search', search);
		return `/admin/pages?${next}`;
	};
	const tabs = $derived([
		{ value: 'tree', label: 'Tree', href: link('') },
		{ value: 'list', label: 'List', href: link('list') },
	]);
</script>

<TabLinks label="View" {tabs} current={view} />
