<script lang="ts">
	import { assetTypes, formatSize } from '../../asset-types.ts';
	import type { AssetSelection } from './asset-selection.svelte.ts';
	import type { AssetsList } from './assets-list.svelte.ts';
	import { formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Table from '../ui/Table.svelte';
	import AssetCheckbox from './AssetCheckbox.svelte';
	import AssetLink from './AssetLink.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import AssetsFooter from './AssetsFooter.svelte';

	let { list, selection }: { list: AssetsList; selection: AssetSelection } = $props();
</script>

<Table label="Files" busy={list.busy} {footer}>
	{#snippet head()}
		{#if list.library?.mayManage}<th class="w-8"><span class="sr-only">Select</span></th>{/if}
		<th>Name</th>
		<th>Type</th>
		<th>Size</th>
		<th>Added</th>
	{/snippet}
	{#if !list.library}
		{#each { length: 5 } as _, index (index)}
			<tr>
				{#each { length: 4 } as _, cell (cell)}
					<td>
						{#if cell === 0}
							<div class="flex items-center gap-3">
								<Skeleton class="size-10 shrink-0" />
								<Skeleton class="w-40" />
							</div>
						{:else}
							<Skeleton class="w-16" />
						{/if}
					</td>
				{/each}
			</tr>
		{/each}
	{/if}
	{#each list.library?.rows ?? [] as row (row.id)}
		<tr
			class={[
				'relative hover:bg-secondary',
				row.id === list.library?.selected?.id && 'bg-secondary',
			]}
		>
			{#if list.library?.mayManage}<td><AssetCheckbox {row} {selection} /></td>{/if}
			<td class="w-2/5 max-w-0 min-w-44">
				<div class="flex items-center gap-3">
					<AssetPreview asset={row} variant="thumb" class="size-10 shrink-0" />
					<div class="min-w-0 flex-1">
						<AssetLink {row} {list} class="block truncate font-medium" />
						<p class="truncate font-mono text-xs text-muted-foreground">
							{[
								row.width && `${row.width} × ${row.height} px`,
								row.folder !== list.folder && row.folder,
							]
								.filter(Boolean)
								.join(' · ')}
						</p>
					</div>
				</div>
			</td>
			<td>{assetTypes[row.type].label}</td>
			<td class="text-muted-foreground">{formatSize(row.size)}</td>
			<Caption as="td">
				{formatAgo(row.created)}
			</Caption>
		</tr>
	{/each}
</Table>

{#snippet footer()}
	<AssetsFooter {list} />
{/snippet}
