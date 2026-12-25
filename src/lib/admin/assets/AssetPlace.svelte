<!-- The open folder with its actions, or with the actions on the chosen files. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api } from '../api.ts';
	import type { AssetSelection } from './asset-selection.svelte.ts';
	import type { AssetsList } from './assets-list.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Rename from './Rename.svelte';

	let { list, selection }: { list: AssetsList; selection: AssetSelection } = $props();
	let renaming = $state(false);

	async function renameFolder(name: string) {
		const path = `assets/${list.container?.handle}/folders` as const;
		const result = await api('PUT', path, { folder: list.folder, name });
		// The former address leads nowhere.
		if (result.ok) await goto(list.openFolder(result.data.folder), { replace: true });
		return result;
	}
	async function deleteFolder() {
		const name = list.folderName;
		const parent = list.folder.split('/').slice(0, -1).join('/');
		const result = await api('DELETE', `assets/${list.container?.handle}/folders`, {
			folder: list.folder,
		});
		if (!result.ok) {
			toast.error(`${name} was not deleted`, { description: result.message });
			return;
		}
		toast.success(`${name} deleted`);
		await goto(list.openFolder(parent), { replace: true });
	}
</script>

<div class="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-2">
	<h2 class="text-base font-semibold wrap-anywhere">{list.placeOf(list.folder)}</h2>
	{#if selection.checked.size > 0}
		<div class="flex flex-wrap items-center gap-2">
			<p role="status">{selection.checked.size} selected</p>
			<Button size="sm" onclick={() => (selection.moving = [...selection.checked.values()])}>
				Move
			</Button>
			<Button variant="ghost" size="sm" onclick={() => selection.clear()}>Clear selection</Button>
		</div>
	{:else if list.folder && list.library?.mayManage}
		<div class="flex gap-2">
			<Button variant="outline" size="sm" onclick={() => (renaming = true)}>Rename folder</Button>
			<Button variant="ghost" size="sm" onclick={deleteFolder}>Delete folder</Button>
		</div>
	{/if}
</div>

{#if list.library?.mayManage && list.container && renaming}
	<Rename bind:open={renaming} thing="folder" name={list.folderName} send={renameFolder} />
{/if}
