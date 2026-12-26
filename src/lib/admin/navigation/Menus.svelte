<script lang="ts">
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import type { MenuList } from '../../server/navigation/menus-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import DeleteSet from '../globals/DeleteSet.svelte';
	import NewSet from '../globals/NewSet.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	let result = $state.raw<ApiResult<MenuList>>();
	let search = $state('');
	let creating = $state(false);
	let deletion = $state<DeleteSet>();

	const mayManage = $derived(result?.ok && result.data.mayManage);
	const rows = $derived(
		(result?.ok ? result.data.rows : []).filter(({ title, handle }) =>
			`${title}\n${handle}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	async function load() {
		result = await api('GET', 'navigation');
	}
	$effect(() => {
		void changes.navigation;
		void load();
	});
</script>

<PageHeader title="Navigation" context="Content">
	<ActionsMenu label="Section actions" variant="outline">
		<MenuItem onSelect={() => void goto('?view=deleted')}>Deleted menus</MenuItem>
	</ActionsMenu>
	{#if mayManage}
		<Button onclick={() => (creating = true)}>
			<Plus aria-hidden="true" />
			New menu
		</Button>
	{/if}
</PageHeader>
<ResourceList
	label="Menus"
	things="menus"
	{result}
	onretry={load}
	shown={rows.length}
	{search}
	placeholder="Search menus…"
	onsearch={(value) => (search = value)}
	columns={6}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	total={result?.ok ? count(rows.length, 'menu') : undefined}
>
	{#snippet head()}
		<th>Title</th>
		<th>Items</th>
		<th>Max depth</th>
		<th>Blueprint</th>
		<th>Updated</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each rows as row (row.handle)}
		<tr class="relative hover:bg-secondary">
			<td class="w-1/4">
				<RowLink href="/admin/navigation/{row.handle}" class="font-medium">
					{row.title}
				</RowLink>
				<p class="font-mono text-xs text-muted-foreground">{row.handle}</p>
			</td>
			<td>{row.items}</td>
			<td>{row.maxDepth}</td>
			<td class="font-mono text-xs text-muted-foreground">navigation/{row.handle}</td>
			<Caption as="td">{formatAgo(row.updated)}</Caption>
			<!-- Above the link of the row. -->
			<td class="relative z-1 w-12">
				{#if mayManage}
					<ActionsMenu label="Actions for {row.title}">
						<MenuItem onSelect={() => void goto(`/admin/navigation/${row.handle}`)}>Edit</MenuItem>
						<MenuItem danger onSelect={() => deletion?.ask(row)}>Delete</MenuItem>
					</ActionsMenu>
				{/if}
			</td>
		</tr>
	{/each}
	{#snippet empty()}
		<Empty title="No menus yet" text="A menu keeps the links of a header or a footer.">
			{#if mayManage}
				<Button variant="outline" onclick={() => (creating = true)}>New menu</Button>
			{/if}
		</Empty>
	{/snippet}
</ResourceList>

{#if creating}<NewSet area="navigation" bind:open={creating} />{/if}
<DeleteSet
	area="navigation"
	bind:this={deletion}
	ondeleted={() => document.getElementById('main')?.focus()}
/>
