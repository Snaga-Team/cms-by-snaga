<!-- Another look of the file, before the places get it. -->
<script lang="ts">
	import type { UseRow } from '../../server/assets/uses.ts';
	import { sentences, type impactOf } from './asset-impact.ts';
	import Alert from '../ui/Alert.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import type { AssetChange } from './AssetUses.svelte';
	import UsesTable from './UsesTable.svelte';

	interface Props {
		change: AssetChange;
		uses: UseRow[];
		impact: ReturnType<typeof impactOf>;
		page: number;
	}
	let { change, uses, impact, page = $bindable() }: Props = $props();
	const { live, liveNames } = $derived(impact);
</script>

{#if change.src}
	<img src={change.src} alt="" class="max-h-60 w-full bg-secondary object-contain" />
{:else if change.asset}
	<AssetPreview asset={change.asset} variant="web" class="h-60" />
{/if}
<p class="text-muted-foreground">{change.details}</p>
<Alert
	variant="warning"
	title={live.length > 0
		? `Updates ${liveNames} on the live site`
		: uses.length > 0
			? 'Only drafts change'
			: 'No CMS content uses this file'}
>
	{sentences(
		uses.length > 0 &&
			`${uses.length > 1 ? `All ${uses.length} uses` : 'The only use'} will receive ${change.receives}.`,
		'Texts of their own stay in place.',
	)}
</Alert>
{#if uses.length > 0}<UsesTable {uses} bind:page newTab />{/if}
