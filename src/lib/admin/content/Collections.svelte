<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import type { CollectionList } from '../../server/content/content-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import NewCollection from './NewCollection.svelte';

	let result = $state.raw<ApiResult<CollectionList>>();
	let creating = $state(false);
	let search = $state('');

	const all = $derived(result?.ok ? result.data.rows : []);
	const mayManage = $derived(result?.ok && result.data.mayManage);
	const rows = $derived(
		all.filter(({ title, handle }) =>
			`${title} ${handle}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);

	async function load() {
		result = await api('GET', 'collections');
	}
	$effect(() => {
		void changes.collections;
		void load();
	});
</script>

<PageHeader title="Collections" context="Content">
	{#if mayManage}
		<Button onclick={() => (creating = true)}>
			<Plus aria-hidden="true" />
			New collection
		</Button>
	{/if}
</PageHeader>
<ResourceList
	label="Collections"
	things="collections"
	{result}
	onretry={load}
	shown={rows.length}
	{search}
	placeholder="Search collections…"
	onsearch={(value) => (search = value)}
	columns={5}
	narrowed={{ active: all.length > 0, clear: () => (search = '') }}
>
	{#snippet head()}
		<th>Title</th>
		<th>Entries</th>
		<th>Blueprint</th>
		<th>Route</th>
		<th>Updated</th>
	{/snippet}
	{#each rows as row (row.handle)}
		<tr class="relative hover:bg-secondary">
			<td>
				<RowLink href="/admin/collections/{row.handle}" class="font-medium">
					{row.title}
				</RowLink>
				<p class="font-mono text-xs text-muted-foreground">{row.handle}</p>
			</td>
			<td>{row.entries}</td>
			<td class="text-muted-foreground">{row.blueprint}</td>
			<td class="text-muted-foreground">
				{#if row.route}<span class="font-mono text-xs">{row.route}</span>{:else}No route{/if}
			</td>
			<Caption as="td">
				{row.updated ? formatAgo(row.updated) : '—'}
			</Caption>
		</tr>
	{/each}
	{#snippet footer()}
		<Caption>
			{rows.length}
			{rows.length === 1 ? 'collection' : 'collections'}
		</Caption>
	{/snippet}
	{#snippet empty()}
		<Empty
			title="No collections yet"
			text="Collections hold entries of one kind: articles, products, events."
		>
			{#if mayManage}
				<Button variant="outline" onclick={() => (creating = true)}>New collection</Button>
			{/if}
		</Empty>
	{/snippet}
</ResourceList>

{#if creating}
	<NewCollection bind:open={creating} sources={result?.ok ? result.data.sources : []} />
{/if}
