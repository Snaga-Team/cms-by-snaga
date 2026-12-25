<!-- What deleting the file does. -->
<script lang="ts">
	import type { UseRow } from '../../server/assets/uses.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { sentences, type impactOf } from './asset-impact.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import UsesFile from './UsesFile.svelte';
	import UsesTable from './UsesTable.svelte';

	interface Props {
		asset: AssetRow;
		uses: UseRow[];
		impact: ReturnType<typeof impactOf>;
		page: number;
	}
	let { asset, uses, impact, page = $bindable() }: Props = $props();
	const { live, drafts, liveNames } = $derived(impact);
</script>

{#if uses.length === 0}
	<UsesFile row={asset} note="No remaining references" />
{:else}
	<Alert variant="warning" title="Deleting breaks {count(uses.length, 'reference')}">
		{sentences(
			live.length > 0 && `${liveNames} will show no file.`,
			drafts > 0 && `${count(drafts, 'draft')} will lose this file.`,
			'External links may break.',
		)}
	</Alert>
	<UsesTable {uses} bind:page />
{/if}
