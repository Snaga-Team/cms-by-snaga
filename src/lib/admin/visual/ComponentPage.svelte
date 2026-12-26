<script lang="ts">
	import type { ComponentView } from '../../server/visual/demo-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { initially } from '../initially.ts';
	import NotFound from '../NotFound.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import ComponentDemo from './ComponentDemo.svelte';

	/** One component of the section Components. */
	let { handle }: { handle: string } = $props();
	const path = initially(() => `components/${handle}` as const);

	let result = $state.raw<ApiResult<ComponentView>>();
	async function load() {
		result = undefined;
		result = await api('GET', path);
	}
	$effect(() => void load());
</script>

{#if result?.ok}
	<ComponentDemo view={result.data} />
{:else if result?.status === 404}
	<NotFound thing="Component" />
{:else}
	<PageHeader title="Component" context="Components" back="/admin/components" />
	{#if result}
		<Card padding={0}>
			<TableState title="Unable to load the component" message={result.message} onretry={load} />
		</Card>
	{:else}
		<div class="flex flex-col gap-3" role="status" aria-label="Loading the component">
			{#each { length: 4 }, index (index)}<Skeleton class="h-16" />{/each}
		</div>
	{/if}
{/if}
