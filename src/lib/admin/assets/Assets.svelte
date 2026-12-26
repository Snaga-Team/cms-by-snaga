<script lang="ts">
	import { goto } from '$app/navigation';
	import FolderPlus from '@lucide/svelte/icons/folder-plus';
	import Upload from '@lucide/svelte/icons/upload';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import type { ContainerSettings } from '../../server/assets/container-changes.ts';
	import { api } from '../api.ts';
	import { AssetSelection } from './asset-selection.svelte.ts';
	import { AssetsList } from './assets-list.svelte.ts';
	import { count } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import DropdownMenu from '../ui/DropdownMenu.svelte';
	import Empty from '../ui/Empty.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import { uploads } from './uploads.svelte.ts';
	import AssetCard from './AssetCard.svelte';
	import AssetFilters from './AssetFilters.svelte';
	import AssetFolders from './AssetFolders.svelte';
	import AssetGrid from './AssetGrid.svelte';
	import AssetPlace from './AssetPlace.svelte';
	import AssetsEmpty from './AssetsEmpty.svelte';
	import AssetTable from './AssetTable.svelte';
	import ContainerForm from './ContainerForm.svelte';
	import FindDuplicates from './FindDuplicates.svelte';
	import MoveAssets from './MoveAssets.svelte';
	import NewFolder from './NewFolder.svelte';
	import NotFound from '../NotFound.svelte';
	import UploadAssets from './UploadAssets.svelte';

	const list = new AssetsList();
	const selection = new AssetSelection(list);
	let creating = $state(false);
	let findsDuplicates = $state(false);

	let makesContainer = $state(false);
	let editing = $state.raw<ContainerSettings>();
	async function editContainer() {
		const result = await api('GET', `assets/${list.container?.handle}`);
		if (result.ok) editing = result.data;
		else toast.error('The container did not open', { description: result.message });
	}
	/** Its files, also when it is another one or has another handle now. */
	function showContainer(handle: string) {
		if (handle !== list.container?.handle) {
			list.clear({ container: handle, folder: '', file: '', search: '', type: '', missing: '' });
		}
	}

	/** A link from Dashboard comes to upload. */
	$effect(() => {
		if (list.filter('upload') !== '1' || !list.library) return;
		const { mayManage } = list.library;
		untrack(() => {
			if (mayManage && list.container) uploads.open(list.container, list.folder);
			void list.show({ upload: '' }, true);
		});
	});
</script>

{#if list.result?.status === 404}
	<NotFound thing="Folder" />
{:else}
	<PageHeader
		title="Assets"
		context="Content"
		note={list.library?.container &&
			[
				count(list.library.all, 'file'),
				list.library.missingAlt > 0 && `${count(list.library.missingAlt, 'image')} without alt`,
			]
				.filter(Boolean)
				.join(' · ')}
	>
		<DropdownMenu>
			{#snippet trigger(props)}
				<Button {...props} variant="outline">More</Button>
			{/snippet}
			{#if list.library?.container}
				<MenuItem
					onSelect={() =>
						list.clear({ missing: 'alt', folder: '', search: '', type: '', file: '' })}
				>
					Images without alt ({list.library.missingAlt})
				</MenuItem>
				<MenuItem onSelect={() => (findsDuplicates = true)}>Find duplicates</MenuItem>
			{/if}
			<MenuItem onSelect={() => void goto('/admin/assets?view=deleted')}>Deleted files</MenuItem>
			{#if list.library?.mayManage}
				{#if list.container}
					<MenuItem onSelect={() => void editContainer()}>Edit container</MenuItem>
				{/if}
				<MenuItem onSelect={() => (makesContainer = true)}>Create container</MenuItem>
			{/if}
		</DropdownMenu>
		{#if list.library?.mayManage && list.container}
			{#if uploads.unfinished}
				<Button variant="outline" onclick={() => (uploads.shown = true)}>Uploads</Button>
			{/if}
			<Button variant="outline" onclick={() => (creating = true)}>
				<FolderPlus aria-hidden="true" />
				New folder
			</Button>
			<Button onclick={() => uploads.open(list.container!, list.folder)}>
				<Upload aria-hidden="true" />
				Upload
			</Button>
		{/if}
	</PageHeader>

	{#if list.library && !list.container}
		<Card padding={0}>
			<Empty
				title="No containers yet"
				text="A container is a place for files with its own disk, types and size limit."
			>
				{#if list.library.mayManage}
					<Button onclick={() => (makesContainer = true)}>Create container</Button>
				{/if}
			</Empty>
		</Card>
	{:else}
		<div
			class={[
				'grid items-start gap-6 lg:grid-cols-[15.5rem_minmax(0,1fr)]',
				list.library?.selected &&
					'xl:grid-cols-[15.5rem_minmax(0,1fr)_20rem] 2xl:grid-cols-[15.5rem_minmax(0,1fr)_29.75rem]',
			]}
		>
			<AssetFolders {list} />

			<div class="min-w-0">
				<AssetFilters {list} />
				<AssetPlace {list} {selection} />

				{#if list.result && (!list.result.ok || !list.result.data.rows.length)}
					<Card padding={0}>
						<AssetsEmpty {list} onnewfolder={() => (creating = true)} />
					</Card>
				{:else if list.asList}
					<AssetTable {list} {selection} />
				{:else}
					<AssetGrid {list} {selection} />
				{/if}
			</div>

			{#if list.library?.selected}
				<div class="lg:col-start-2 xl:col-start-3">
					<AssetCard
						asset={list.library.selected}
						place={list.placeOf(list.library.selected.folder)}
						closeHref={list.link({ file: '' })}
						locales={list.library.locales}
						nextHref={list.nextHref}
						mayManage={list.library.mayManage}
						onmove={() => (selection.moving = [list.library!.selected!])}
						ongone={() => void list.show({ file: '' })}
					/>
				</div>
			{/if}
		</div>

		{#if list.library && list.container && findsDuplicates}
			<FindDuplicates
				bind:open={findsDuplicates}
				container={list.container}
				folders={list.library.folders}
				mayManage={list.library.mayManage}
				ongone={(id) => {
					if (list.filter('file') === id) void list.show({ file: '' });
				}}
			/>
		{/if}
		{#if list.library?.mayManage && list.container}
			{#if creating}
				<NewFolder
					bind:open={creating}
					container={list.container.handle}
					parent={list.folder}
					place={list.placeOf(list.folder)}
					oncreated={(path) => void goto(list.openFolder(path))}
				/>
			{/if}
			{#if selection.moving}
				<MoveAssets
					bind:open={
						() => selection.moving !== undefined, (open) => !open && (selection.moving = undefined)
					}
					container={list.container}
					folders={list.library.folders}
					files={selection.moving}
					onmoved={() => selection.clear()}
				/>
			{/if}
			<UploadAssets containers={list.library.containers} />
		{/if}
	{/if}
	{#if list.library?.mayManage}
		{#if makesContainer}
			<ContainerForm
				bind:open={makesContainer}
				disks={list.library.disks}
				onsaved={showContainer}
			/>
		{/if}
		{#if editing}
			<ContainerForm
				bind:open={() => editing !== undefined, (open) => !open && (editing = undefined)}
				disks={list.library.disks}
				settings={editing}
				onsaved={showContainer}
			/>
		{/if}
	{/if}
{/if}
