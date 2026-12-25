<!-- The first step: where the file is used. -->
<script lang="ts">
	import type { Uses } from '../../server/assets/uses.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { detailsOf } from './asset-impact.ts';
	import Alert from '../ui/Alert.svelte';
	import UsesFile from './UsesFile.svelte';
	import UsesTable from './UsesTable.svelte';

	interface Props {
		asset: AssetRow;
		view: Uses;
		page: number;
	}
	let { asset, view, page = $bindable() }: Props = $props();
	const uses = $derived(view.uses);
</script>

<UsesFile row={asset} note={detailsOf(asset)} />
{#if view.restricted === 'hidden'}
	<Alert variant="info">The file is also used in sections that you cannot open.</Alert>
{/if}
{#if uses.length > 0}
	<UsesTable {uses} bind:page />
{:else if !view.restricted}
	<p class="text-muted-foreground">No CMS content uses this file.</p>
{/if}
