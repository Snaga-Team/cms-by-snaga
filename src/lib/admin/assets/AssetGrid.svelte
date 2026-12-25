<script lang="ts">
	import type { AssetSelection } from './asset-selection.svelte.ts';
	import type { AssetsList } from './assets-list.svelte.ts';
	import Badge from '../ui/Badge.svelte';
	import Card from '../ui/Card.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import AssetCheckbox from './AssetCheckbox.svelte';
	import AssetLink from './AssetLink.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import AssetsFooter from './AssetsFooter.svelte';

	let { list, selection }: { list: AssetsList; selection: AssetSelection } = $props();
</script>

<ul
	aria-label="Files"
	aria-busy={list.busy}
	class="grid grid-cols-[repeat(auto-fill,minmax(min(12rem,100%),1fr))] gap-4"
>
	{#if !list.library}
		{#each { length: 6 } as _, index (index)}
			<Card as="li" padding={3}><Skeleton class="h-32 w-full" /></Card>
		{/each}
	{/if}
	{#each list.library?.rows ?? [] as row (row.id)}
		<li class="relative border bg-card text-card-foreground hover:bg-secondary">
			<AssetPreview asset={row} variant="thumb" class="h-32" />
			<div class="flex items-start justify-between gap-2 p-3">
				<div class="min-w-0">
					<AssetLink {row} {list} class="block truncate text-base font-medium" />
					<p class="truncate text-muted-foreground">
						{list.describe(row)}{row.folder === list.folder ? '' : ` / ${row.folder}`}
					</p>
				</div>
				<div class="flex shrink-0 items-center gap-2">
					{#if row.id === list.library?.selected?.id}<Badge>Selected</Badge>{/if}
					{#if list.library?.mayManage}<AssetCheckbox {row} {selection} />{/if}
				</div>
			</div>
		</li>
	{/each}
</ul>
<div class="mt-4 flex flex-wrap items-center justify-between gap-4">
	<AssetsFooter {list} />
</div>
