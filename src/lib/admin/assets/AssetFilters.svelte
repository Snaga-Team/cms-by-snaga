<!-- Search, filters, order and view of the library. -->
<script lang="ts">
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import List from '@lucide/svelte/icons/list';
	import { assetTypes } from '../../asset-types.ts';
	import type { AssetSort } from '../../server/assets/assets-api.ts';
	import type { AssetsList } from './assets-list.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Select from '../ui/Select.svelte';
	import TableToolbar from '../ui/TableToolbar.svelte';

	let { list }: { list: AssetsList } = $props();

	const sorts: { value: AssetSort; label: string }[] = [
		{ value: 'newest', label: 'Newest first' },
		{ value: 'oldest', label: 'Oldest first' },
		{ value: 'name', label: 'Name' },
		{ value: 'largest', label: 'Largest first' },
	];
</script>

<TableToolbar
	search={list.typed}
	placeholder="Search {list.folderName}…"
	onsearch={(value) => list.search(value)}
>
	<Select
		class="w-32!"
		aria-label="Type"
		placeholder="All types"
		emptyLabel="All types"
		value={list.filter('type')}
		options={(list.container?.types ?? []).map((type) => ({
			value: type,
			label: assetTypes[type].label,
		}))}
		onchange={(type) => list.show({ type })}
	/>
	<Button
		variant="outline"
		aria-pressed={list.missingAlt}
		class={list.missingAlt ? 'bg-secondary' : 'text-muted-foreground'}
		onclick={() => list.show({ missing: list.missingAlt ? '' : 'alt' })}
	>
		Missing alt
	</Button>
	<Select
		class="w-36!"
		aria-label="Order"
		value={list.filter('sort') || 'newest'}
		options={sorts}
		onchange={(sort) => list.show({ sort: sort === 'newest' ? '' : sort })}
	/>
	<nav aria-label="View" class="flex">
		{@render viewLink('', 'Grid', LayoutGrid)}
		{@render viewLink('list', 'List', List)}
	</nav>
</TableToolbar>

{#snippet viewLink(view: string, label: string, Icon: typeof List)}
	<Button
		variant="outline"
		size="icon"
		href={list.link({ view })}
		aria-label={label}
		aria-current={list.filter('view') === view ? 'true' : undefined}
		data-sveltekit-reset="false"
		class={list.filter('view') === view ? 'bg-secondary' : 'text-muted-foreground'}
	>
		<Icon aria-hidden="true" />
	</Button>
{/snippet}
