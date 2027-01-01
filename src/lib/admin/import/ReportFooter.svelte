<script lang="ts">
	import type { ReportPage } from '../../server/import/import-types.ts';
	import { count } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import Pagination from '../ui/Pagination.svelte';

	interface Props {
		list: ReportPage<unknown>;
		noun: [one: string, many: string];
		link: (changes: Record<string, string>) => string;
	}
	let { list, noun, link }: Props = $props();
	const first = $derived((list.page - 1) * list.size + 1);
</script>

<Caption role="status">
	{#if list.rows.length > 0}{first}–{first + list.rows.length - 1} of{/if}
	{count(list.total, ...noun)}
</Caption>
{#if list.pages > 1}
	<Pagination
		page={list.page}
		pages={list.pages}
		href={(page) => link({ page: page === 1 ? '' : String(page) })}
	/>
{/if}
