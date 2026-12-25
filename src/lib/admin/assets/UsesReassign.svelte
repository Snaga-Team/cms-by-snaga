<!-- Another file for all places. -->
<script lang="ts">
	import type { UseRow } from '../../server/assets/uses.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { detailsOf } from './asset-impact.ts';
	import { count } from '../format.ts';
	import UsesFile from './UsesFile.svelte';
	import UsesTable from './UsesTable.svelte';

	interface Props {
		asset: AssetRow;
		target: AssetRow;
		uses: UseRow[];
		page: number;
	}
	let { asset, target, uses, page = $bindable() }: Props = $props();
</script>

<div class="grid gap-3 sm:grid-cols-2">
	<div class="min-w-0">
		<p class="mb-1 font-medium">From</p>
		<UsesFile row={asset} note="Current / {count(uses.length, 'use')}" />
	</div>
	<div class="min-w-0">
		<p class="mb-1 font-medium">To</p>
		<UsesFile row={target} note="Replacement / {detailsOf(target)}" />
	</div>
</div>
<UsesTable {uses} bind:page />
