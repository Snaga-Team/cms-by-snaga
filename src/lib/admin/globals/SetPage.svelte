<script lang="ts">
	import type { GlobalView } from '../../server/globals/globals-types.ts';
	import type { MenuView } from '../../server/navigation/menus-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { setKinds, type SetArea } from './set-kinds.ts';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import GlobalForm from './GlobalForm.svelte';
	import MenuForm from '../navigation/MenuForm.svelte';
	import NotFound from '../NotFound.svelte';

	/** The parent makes a new one for another set or locale. */
	interface Props {
		area: SetArea;
		handle: string;
		locale: string | null;
	}
	let { area, handle, locale }: Props = $props();
	const kind = $derived(setKinds[area]);
	let result = $state.raw<ApiResult<GlobalView | MenuView>>();

	async function load() {
		result = undefined;
		const query = locale === null ? '' : `?${new URLSearchParams({ locale })}`;
		result = await api('GET', `${area}/${handle}${query}`);
	}
	void load();
</script>

{#if !result}
	<div class="flex flex-col gap-6" role="status" aria-label="Loading the {kind.thing}">
		<Skeleton class="h-10 w-60" />
		<Skeleton class="h-80 w-full" />
	</div>
{:else if result.ok}
	{#if 'maxDepth' in result.data}
		<MenuForm view={result.data} />
	{:else}
		<GlobalForm view={result.data} />
	{/if}
{:else if result.status === 404}
	<NotFound thing={kind.title} />
{:else}
	<TableState title="Unable to load the {kind.thing}" message={result.message} onretry={load} />
{/if}
