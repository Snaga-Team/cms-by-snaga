<script lang="ts">
	import type { UtilitiesView } from '../../server/utilities/utilities-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import NotFound from '../NotFound.svelte';
	import UtilitiesCache from './UtilitiesCache.svelte';
	import UtilitiesLog from './UtilitiesLog.svelte';
	import UtilitiesSessions from './UtilitiesSessions.svelte';
	import UtilitiesSystem from './UtilitiesSystem.svelte';

	let view = $state.raw<UtilitiesView>();
	let failure = $state.raw<Extract<ApiResult<unknown>, { ok: false }>>();

	async function load() {
		const result = await api('GET', 'utilities');
		failure = result.ok ? undefined : result;
		if (result.ok) view = result.data;
	}
	void load();
</script>

{#if failure?.status === 404}
	<NotFound thing="Page" />
{:else}
	<PageHeader title="Utilities" context="Tools" />
	{#if view}
		<div class="flex flex-wrap items-start gap-6">
			<div class="flex min-w-0 flex-[999_1_36rem] flex-col gap-4">
				<UtilitiesSystem {view} />
				<UtilitiesCache {view} onchange={(next) => (view = next)} onrefused={load} />
				<UtilitiesLog timeZone={view.timeZone} />
			</div>
			{#if view.seesSessions}
				<div class="min-w-0 flex-[1_1_36rem]"><UtilitiesSessions /></div>
			{/if}
		</div>
	{:else if failure}
		<Card padding={0}>
			<TableState title="Utilities could not be loaded" message={failure.message} onretry={load} />
		</Card>
	{:else}
		<Skeleton class="h-60 w-full" />
	{/if}
{/if}
