<!-- New contents for the same file. The window keeps the chosen one. -->
<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import { acceptedFiles, assetTypes, formatSize } from '../../asset-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { sentences, type impactOf } from './asset-impact.ts';
	import Alert from '../ui/Alert.svelte';
	import UsesFile from './UsesFile.svelte';

	interface Props {
		asset: AssetRow;
		file?: File;
		/** The address of the chosen picture. */
		picture: string;
		busy: boolean;
		progress: number;
		/** How many places get the new contents. */
		count: number;
		impact: ReturnType<typeof impactOf>;
		onchoose: (file: File) => void;
	}
	let { asset, file, picture, busy, progress, count, impact, onchoose }: Props = $props();
	const { live, liveNames } = $derived(impact);
	let input = $state<HTMLInputElement>();

	export function browse() {
		input?.click();
	}
</script>

<UsesFile row={asset} note="Current version · {formatSize(asset.size)}" />
<p class="flex items-center justify-center gap-2">
	<ArrowDown class="size-4" aria-hidden="true" /> Replace with
</p>
<div class="flex items-center gap-3 border p-3">
	{#if picture}
		<img src={picture} alt="" class="size-10 shrink-0 object-cover" />
	{/if}
	<div class="min-w-0 flex-1">
		<p class="truncate font-medium">{file?.name ?? 'No file chosen'}</p>
		<p class="text-xs text-muted-foreground" role="status">
			{#if !file}
				{assetTypes[asset.type].label}, the same format
			{:else if busy}
				{progress < 100 ? `Uploading · ${progress}%` : 'Optimizing'}
			{:else}
				New upload · {formatSize(file.size)}
			{/if}
		</p>
	</div>
</div>
<input
	bind:this={input}
	type="file"
	hidden
	accept={acceptedFiles([asset.type])}
	onchange={(event) => {
		const [next] = event.currentTarget.files ?? [];
		if (next) onchoose(next);
		// The same file can be chosen again.
		event.currentTarget.value = '';
	}}
/>
<Alert
	variant="warning"
	title={count > 0
		? `${count > 1 ? `All ${count} uses` : 'The only use'} will update immediately`
		: 'No CMS content uses this file'}
>
	{sentences(
		live.length > 0 &&
			`${liveNames} ${live.length > 1 ? 'change' : 'changes'} on the live site at once.`,
		'The name and the description stay the same. The former contents stay in Version history.',
		!!asset.edit && 'The crop is removed: it was made for the former picture.',
	)}
</Alert>
