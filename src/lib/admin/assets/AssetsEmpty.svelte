<!-- Why the library shows no files. -->
<script lang="ts">
	import type { AssetsList } from './assets-list.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import TableState from '../ui/TableState.svelte';
	import { uploads } from './uploads.svelte.ts';

	let { list, onnewfolder }: { list: AssetsList; onnewfolder: () => void } = $props();
</script>

{#if list.result && !list.result.ok}
	<TableState
		title="Unable to load files"
		message={list.result.message}
		onretry={() => list.retry()}
	/>
{:else if list.missingAlt && !list.filter('search') && !list.filter('type')}
	<Empty title="Every image has alt" text="Nothing in {list.folderName} waits for a description.">
		<Button onclick={() => list.clear({ missing: '' })}>Show all files</Button>
	</Empty>
{:else if list.filter('search') || list.filter('type')}
	<Empty
		title="No matching files"
		text="Nothing in {list.folderName} fits the search and the filters."
	>
		<div class="flex flex-wrap justify-center gap-2">
			<Button onclick={() => list.clear({ search: '', type: '', missing: '' })}>
				Clear filters
			</Button>
			{#if list.folder}
				<Button variant="outline" onclick={() => list.clear({ folder: '' })}>
					Search all folders
				</Button>
			{/if}
		</div>
	</Empty>
{:else}
	<Empty title="No files in {list.folderName}" text={list.placeOf(list.folder)}>
		{#if list.library?.mayManage && list.container}
			<div class="flex flex-wrap justify-center gap-2">
				<Button onclick={() => uploads.open(list.container!, list.folder)}>Upload</Button>
				<Button variant="outline" onclick={onnewfolder}>New folder</Button>
			</div>
		{/if}
	</Empty>
{/if}
