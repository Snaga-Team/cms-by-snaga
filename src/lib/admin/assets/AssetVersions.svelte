<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { describeFont, formatSize } from '../../asset-types.ts';
	import { imageFormats, siteSize } from '../../image-edit.ts';
	import type { VersionRow } from '../../server/assets/asset-images-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { formatAgo, formatDate } from '../format.ts';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import type { AssetChange } from './AssetUses.svelte';

	interface Props {
		open: boolean;
		asset: AssetRow;
		/** Opens the list of places over this window. */
		review: (change: AssetChange) => void;
		onrestored: () => void;
	}
	let { open = $bindable(), asset, review, onrestored }: Props = $props();

	const path = $derived(`assets/${asset.container}/files/${asset.id}` as const);
	let result = $state.raw<ApiResult<VersionRow[]>>();
	async function load() {
		result = await api('GET', `${path}/versions`);
	}
	$effect(() => {
		void changes.assets;
		void load();
	});

	const details = ({ width, height, edit, font, size }: VersionRow) => {
		const original = width && height ? { width, height } : undefined;
		return [
			font && describeFont(font),
			original && `${width} × ${height} px`,
			formatSize(size),
			original && edit
				? `Edited to ${Object.values(siteSize(original, edit)).join(' × ')} px, ${imageFormats[edit.format]}`
				: '',
		]
			.filter(Boolean)
			.join(' / ');
	};

	function restore(row: VersionRow) {
		const { name } = asset;
		review({
			title: 'Restore this version?',
			asset: row,
			details: `${formatDate(row.made)} by ${row.by} / ${details(row)}`,
			receives: 'this version',
			action: 'Restore',
			send: (seen) => api('POST', `${path}/restore`, { version: row.version, seen }),
			ondone: () => {
				toast.success(`${name} restored`, {
					description: 'What it was before is in Version history.',
				});
				onrestored();
			},
		});
	}
</script>

<Dialog bind:open title="Version history" description={asset.name} class="max-w-140">
	{#if !result}
		<Skeleton class="h-32 w-full" />
	{:else if !result.ok}
		<TableState title="Unable to load the versions" message={result.message} onretry={load} />
	{:else}
		<ul class="flex flex-col gap-3">
			{#each result.data as row (row.version ?? 'current')}
				<li class="flex flex-wrap items-center gap-3 border p-3">
					<AssetPreview asset={row} variant="thumb" class="size-12 shrink-0" />
					<div class="min-w-0 flex-1">
						<p class="font-medium">
							<time datetime={row.made} title={formatDate(row.made)}>{formatAgo(row.made)}</time>
							by {row.by}
						</p>
						<p class="text-xs text-muted-foreground">{details(row)}</p>
						{#if !row.available}
							<p class="text-xs text-muted-foreground">Its original is not on this server</p>
						{/if}
					</div>
					{#if !row.version}
						<Badge>Current</Badge>
					{:else if row.available}
						<Button
							variant="outline"
							size="sm"
							aria-label="Restore the version of {formatDate(row.made)} by {row.by}"
							onclick={() => restore(row)}
						>
							Restore
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if result.data.length === 1}
			<p class="mt-3 text-muted-foreground">
				Earlier versions appear here after an edit or a replacement.
			</p>
		{/if}
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
	{/snippet}
</Dialog>
