<!-- Some places are closed to the person, so the file stays as it is. -->
<script lang="ts">
	import type { UseRow } from '../../server/assets/uses.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { detailsOf } from './asset-impact.ts';
	import Alert from '../ui/Alert.svelte';
	import UsesFile from './UsesFile.svelte';
	import UsesTable from './UsesTable.svelte';

	interface Props {
		asset: AssetRow;
		uses: UseRow[];
		page: number;
		newTab: boolean;
	}
	let { asset, uses, page = $bindable(), newTab }: Props = $props();
</script>

<UsesFile row={asset} note={detailsOf(asset)} />
<Alert variant="warning" title="Some references are restricted">
	You cannot replace or delete this file. Ask a site administrator to review it.
</Alert>
{#if uses.length > 0}<UsesTable {uses} {newTab} bind:page />{/if}
