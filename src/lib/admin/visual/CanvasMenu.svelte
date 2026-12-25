<script lang="ts">
	import type { MenuView } from '../../server/navigation/menus-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import type { PageMenu } from './page-menu.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import CanvasMenuTree from './CanvasMenuTree.svelte';

	/** The menu that the page shows, in place of the layers. The page stays as it was. */
	let { menu, inert, onclose }: { menu: PageMenu; inert: boolean; onclose: () => void } = $props();
	let result = $state.raw<ApiResult<MenuView>>();

	async function load() {
		const { handle, locale } = menu.opened!;
		result = undefined;
		result = await api('GET', `navigation/${handle}?${new URLSearchParams({ locale })}`);
		if (result.ok) menu.title = result.data.title;
	}
	void load();
</script>

<section class="flex w-70 shrink-0 flex-col border-r bg-card text-card-foreground" {inert}>
	{#if result?.ok}
		<CanvasMenuTree view={result.data} {menu} {onclose} />
	{:else if result}
		<div class="flex flex-col items-start gap-3 p-4" role="alert">
			<p>{result.status === 404 ? 'This menu is no longer there.' : result.message}</p>
			<div class="flex gap-2">
				{#if result.status !== 404}<Button onclick={load}>Retry</Button>{/if}
				<Button variant="outline" onclick={onclose}>Close</Button>
			</div>
		</div>
	{:else}
		<div class="flex flex-col gap-3 p-4" role="status" aria-label="Loading the menu">
			<Skeleton class="h-6 w-40" />
			<Skeleton class="h-40 w-full" />
		</div>
	{/if}
</section>
