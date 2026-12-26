<script lang="ts">
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import type { GlobalList } from '../../server/globals/globals-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import DeleteSet from './DeleteSet.svelte';
	import EntryLocales from '../content/EntryLocales.svelte';
	import NewSet from './NewSet.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	let result = $state.raw<ApiResult<GlobalList>>();
	let search = $state('');
	let creating = $state(false);
	let deletion = $state<DeleteSet>();

	const mayManage = $derived(result?.ok && result.data.mayManage);
	const rows = $derived(
		(result?.ok ? result.data.rows : []).filter(({ title, handle }) =>
			`${title}\n${handle}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const groups = $derived(
		[
			{ name: 'Standard', rows: rows.filter(({ standard }) => standard) },
			{ name: 'Custom sets', rows: rows.filter(({ standard }) => !standard) },
		].filter(({ rows }) => rows.length > 0),
	);

	async function load() {
		result = await api('GET', 'globals');
	}
	$effect(() => {
		void changes.globals;
		void load();
	});
</script>

<PageHeader title="Globals" context="Content">
	<ActionsMenu label="Section actions" variant="outline">
		<MenuItem onSelect={() => void goto('?view=deleted')}>Deleted global sets</MenuItem>
	</ActionsMenu>
	{#if mayManage}
		<Button onclick={() => (creating = true)}>
			<Plus aria-hidden="true" />
			New global set
		</Button>
	{/if}
</PageHeader>
<ResourceList
	label="Global sets"
	things="global sets"
	{result}
	onretry={load}
	shown={rows.length}
	{search}
	placeholder="Search global sets…"
	onsearch={(value) => (search = value)}
	columns={5}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	total={result?.ok ? count(rows.length, 'global set') : undefined}
>
	{#snippet head()}
		<th>Title</th>
		<th>Fields</th>
		<th>Locales</th>
		<th>Updated</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each groups as group (group.name)}
		<tr class="bg-linear-to-r from-primary/10 to-transparent">
			<Caption as="th" tracked tone="primary" class="h-10" colspan="5" scope="rowgroup">
				{group.name}
			</Caption>
		</tr>
		{#each group.rows as row (row.handle)}
			<tr class="relative hover:bg-secondary">
				<td class="w-1/4">
					<RowLink href="/admin/globals/{row.handle}" class="font-medium">
						{row.title}
					</RowLink>
					<p class="font-mono text-xs text-muted-foreground">{row.handle}</p>
				</td>
				<td>{row.fields}</td>
				<td>
					{#if row.locales}
						<EntryLocales locales={row.locales} />
					{:else}
						<span class="text-muted-foreground">Not localized</span>
					{/if}
				</td>
				<Caption as="td">{formatAgo(row.updated)}</Caption>
				<!-- Above the link of the row. -->
				<td class="relative z-1 w-12">
					{#if mayManage}
						<ActionsMenu label="Actions for {row.title}">
							<MenuItem onSelect={() => void goto(`/admin/globals/${row.handle}`)}>Edit</MenuItem>
							<MenuItem danger onSelect={() => deletion?.ask(row)}>Delete</MenuItem>
						</ActionsMenu>
					{/if}
				</td>
			</tr>
		{/each}
	{/each}
	{#snippet empty()}
		<Empty
			title="No global sets yet"
			text="A global set keeps what many pages share: contacts, social links."
		>
			{#if mayManage}
				<Button variant="outline" onclick={() => (creating = true)}>New global set</Button>
			{/if}
		</Empty>
	{/snippet}
</ResourceList>

{#if creating}<NewSet area="globals" bind:open={creating} />{/if}
<DeleteSet
	area="globals"
	bind:this={deletion}
	ondeleted={() => document.getElementById('main')?.focus()}
/>
