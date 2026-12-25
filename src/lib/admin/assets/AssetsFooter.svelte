<script lang="ts">
	import type { AssetsList } from './assets-list.svelte.ts';
	import { count } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import Pagination from '../ui/Pagination.svelte';

	let { list }: { list: AssetsList } = $props();
</script>

{#if list.library}
	<Caption role="status">
		{list.library.total === list.library.all ? '' : `${list.library.total} of `}{count(
			list.library.all,
			'file',
		)}
	</Caption>
	{#if list.library.pages > 1}
		<Pagination
			page={list.library.page}
			pages={list.library.pages}
			href={(n) => list.link({ page: n === 1 ? '' : String(n) })}
		/>
	{/if}
{/if}
