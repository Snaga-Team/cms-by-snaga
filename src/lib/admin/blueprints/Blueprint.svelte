<script lang="ts">
	import type { BlueprintView } from '../../server/blueprints/blueprint-types.ts';
	import { apiAs, type ApiResult } from '../api.ts';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import BlueprintBuilder from './BlueprintBuilder.svelte';
	import NotFound from '../NotFound.svelte';

	/** The parent makes a new one for another blueprint. */
	let { path }: { path: string } = $props();
	let result = $state.raw<ApiResult<BlueprintView>>();
	async function load() {
		result = undefined;
		result = await apiAs<BlueprintView>('GET', path);
	}
	void load();
</script>

{#if !result}
	<div class="flex flex-col gap-6" role="status" aria-label="Loading the blueprint">
		<Skeleton class="h-10 w-60" />
		<Skeleton class="h-80 w-full" />
	</div>
{:else if result.ok}
	<BlueprintBuilder view={result.data} />
{:else if result.status === 404}
	<NotFound thing="Blueprint" />
{:else}
	<TableState title="Unable to load the blueprint" message={result.message} onretry={load} />
{/if}
