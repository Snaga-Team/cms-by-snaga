<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { formatSize } from '../../asset-types.ts';
	import type { DeletedAssetList, DeletedAssetRow } from '../../server/assets/asset-uses-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { restoreAsset } from './restore-asset.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Caption from '../ui/Caption.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import DeletedList from '../content/DeletedList.svelte';

	let result = $state.raw<ApiResult<DeletedAssetList>>();
	let search = $state('');
	/** The file that a question is about. */
	let target = $state.raw<DeletedAssetRow>();
	let restoring = $state(false);

	const list = $derived(result?.ok ? result.data : undefined);
	const placeOf = ({ place, folder }: DeletedAssetRow) =>
		[place, ...folder.split('/')].filter(Boolean).join(' / ');
	const rows = $derived.by(() => {
		const text = search.trim().toLowerCase();
		return (list?.rows ?? []).filter((row) =>
			`${row.name}\n${placeOf(row)}`.toLowerCase().includes(text),
		);
	});

	async function load() {
		result = await api('GET', 'assets/deleted');
	}
	$effect(() => {
		void changes.assets;
		void load();
	});

	/** The row with the focused button is gone. */
	const leaveRow = () => document.getElementById('main')?.focus();

	async function restore(row: DeletedAssetRow) {
		await restoreAsset(row);
		leaveRow();
	}
	async function erase({ id, name }: DeletedAssetRow) {
		const answer = await api('DELETE', `assets/deleted/${id}`);
		if (answer.ok) toast.success(`${name} deleted permanently`);
		else toast.error('The file was not deleted', { description: answer.message });
		await load();
		leaveRow();
	}
</script>

<DeletedList
	thing="file"
	things="files"
	context="Assets"
	back="/admin/assets"
	{result}
	onretry={load}
	{rows}
	total={list?.rows.length}
	keyOf={(row) => row.id}
	nameOf={(row) => row.name}
	mayAct={() => !!list?.mayManage}
	{search}
	onsearch={(value) => (search = value)}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	leading={2}
	width="w-16"
	onrestore={(row) => {
		target = row;
		restoring = true;
	}}
	onerase={(row) => void erase(row)}
	eraseTitle={(row) => `Delete ${row?.name} permanently?`}
	eraseDescription="The file is removed from the site folder. This cannot be undone."
>
	{#snippet head()}
		<th>Name</th>
		<th>Size</th>
	{/snippet}
	{#snippet cells(row)}
		<td class="w-2/5 max-w-0 min-w-60">
			<div class="flex items-center gap-3">
				<AssetPreview asset={row} variant="thumb" class="size-10 shrink-0" />
				<div class="min-w-0">
					<p class="truncate font-medium" title={row.name}>{row.name}</p>
					<Caption verbatim class="truncate">{placeOf(row)}</Caption>
				</div>
			</div>
		</td>
		<td class="text-muted-foreground">{formatSize(row.size)}</td>
	{/snippet}
</DeletedList>
<AlertDialog
	bind:open={restoring}
	title="Restore {target?.name}?"
	description="This restores the file and reconnects the references that still name it, including live uses. New selections stay in place."
	confirm="Restore file"
	onconfirm={() => target && void restore(target)}
/>
