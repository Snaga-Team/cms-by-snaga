<script lang="ts">
	import type { FormView } from '../../server/forms/forms-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import FormEditor from './FormEditor.svelte';
	import NotFound from '../NotFound.svelte';

	/** The parent makes a new one for another form. */
	let { handle, tab }: { handle: string; tab: 'fields' | 'settings' } = $props();
	let result = $state.raw<ApiResult<FormView>>();
	async function load() {
		result = undefined;
		result = await api('GET', `forms/${handle}`);
	}
	void load();
</script>

{#if !result}
	<div class="flex flex-col gap-6" role="status" aria-label="Loading the form">
		<Skeleton class="h-10 w-60" />
		<Skeleton class="h-80 w-full" />
	</div>
{:else if result.ok && (tab === 'fields' || result.data.mayManage)}
	<FormEditor view={result.data} {tab} onreload={load} />
{:else if result.ok || result.status === 404}
	<NotFound thing="Form" />
{:else}
	<TableState title="Unable to load the form" message={result.message} onretry={load} />
{/if}
