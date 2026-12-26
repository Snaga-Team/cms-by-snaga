<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Plus from '@lucide/svelte/icons/plus';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Upload from '@lucide/svelte/icons/upload';
	import { PAGES } from '../../admin-path.ts';
	import type { ActionsData } from '../../server/dashboard/dashboard-types.ts';
	import { clearCache } from '../utilities/clear-cache.ts';
	import Button from '../ui/Button.svelte';
	import DropdownMenu from '../ui/DropdownMenu.svelte';
	import NewEntry from '../content/NewEntry.svelte';
	import MenuItem from '../ui/MenuItem.svelte';

	let { data }: { data: ActionsData } = $props();

	const page = $derived(data.create.find(({ collection }) => collection === PAGES));
	const others = $derived(data.create.filter(({ collection }) => collection !== PAGES));
	let chosen = $state.raw<ActionsData['create'][number]>();
	let creating = $state(false);
	function create(where: ActionsData['create'][number]) {
		chosen = where;
		creating = true;
	}

	let clearing = $state(false);
	async function clear() {
		clearing = true;
		await clearCache();
		clearing = false;
	}
</script>

<div class="flex flex-wrap gap-2">
	{#if page}
		<Button onclick={() => create(page)}>
			<Plus aria-hidden="true" />
			New page
		</Button>
	{/if}
	{#if others.length === 1}
		<Button variant="outline" onclick={() => create(others[0]!)}>
			<Plus aria-hidden="true" />
			New entry in {others[0]!.title}
		</Button>
	{:else if others.length > 1}
		<DropdownMenu>
			{#snippet trigger(props)}
				<Button {...props} variant="outline">
					New entry
					<ChevronDown aria-hidden="true" />
				</Button>
			{/snippet}
			{#each others as where (where.collection)}
				<MenuItem onSelect={() => create(where)}>{where.title}</MenuItem>
			{/each}
		</DropdownMenu>
	{/if}
	{#if data.mayUpload}
		<Button variant="outline" href="/admin/assets?upload=1">
			<Upload aria-hidden="true" />
			Upload asset
		</Button>
	{/if}
	{#if data.mayClearCache}
		<Button variant="outline" disabled={clearing} onclick={clear}>
			<RefreshCw aria-hidden="true" />
			Clear cache
		</Button>
	{/if}
</div>

{#if chosen}
	{#key chosen}
		<NewEntry
			bind:open={creating}
			collection={chosen.collection}
			locale={chosen.locale}
			route={chosen.route}
		/>
	{/key}
{/if}
