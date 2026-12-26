<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import type { GroupList, GroupRow } from '../../server/access/groups-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import DeleteGroup from './DeleteGroup.svelte';
	import GroupForm from './GroupForm.svelte';
	import Restricted from '../Restricted.svelte';
	import RoleTabs from './RoleTabs.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	let result = $state.raw<ApiResult<GroupList>>();
	let search = $state('');
	/** Undefined: closed. */
	let creating = $state.raw<{ copyOf?: GroupRow }>();
	let deletion = $state<DeleteGroup>();

	const may = $derived(result?.ok ? result.data.may : undefined);
	const rows = $derived(
		(result?.ok ? result.data.rows : []).filter(({ name, handle, description }) =>
			`${name} ${handle} ${description}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);

	async function load() {
		result = await api('GET', 'groups');
	}
	function retry() {
		result = undefined;
		void load();
	}
	void load();
</script>

{#if result?.status === 404}
	<!-- The section is open, but the role gives no right to see groups. -->
	<Restricted />
{:else}
	<PageHeader title="Roles & groups" context="Users">
		{#if may?.create}
			<Button onclick={() => (creating = {})}>
				<Plus aria-hidden="true" />
				New group
			</Button>
		{/if}
	</PageHeader>
	<ResourceList
		label="Groups"
		things="groups"
		{result}
		onretry={retry}
		shown={rows.length}
		{search}
		placeholder="Search groups…"
		onsearch={(value) => (search = value)}
		columns={6}
		narrowed={{ active: !!search, clear: () => (search = '') }}
		total={count(rows.length, 'group')}
	>
		{#snippet toolbar()}
			{#if may?.roles}<RoleTabs current="groups" />{/if}
		{/snippet}
		{#snippet head()}
			<th>Group</th>
			<th>Users</th>
			<th>Roles</th>
			<th>Description</th>
			<th>Updated</th>
			<th><span class="sr-only">Actions</span></th>
		{/snippet}
		{#each rows as row (row.handle)}
			<tr class="relative hover:bg-secondary">
				<td>
					<RowLink href="/admin/roles/groups/{row.handle}" class="font-medium">
						{row.name}
					</RowLink>
					<p class="font-mono text-xs text-muted-foreground">{row.handle}</p>
				</td>
				<td>{row.users}</td>
				<td class="text-muted-foreground">{row.roles.join(', ') || '—'}</td>
				<td class="w-2/5 max-w-0 min-w-60 text-muted-foreground">
					<p class="truncate" title={row.description}>{row.description}</p>
				</td>
				<Caption as="td">{formatAgo(row.updated)}</Caption>
				<td class="text-right">
					{#if may?.create || may?.remove}
						<!-- Above the link of the row. -->
						<ActionsMenu label="Actions for {row.name}" class="relative z-1">
							{#if may.create}
								<MenuItem onSelect={() => (creating = { copyOf: row })}>Duplicate</MenuItem>
							{/if}
							{#if may.remove}
								<MenuItem danger onSelect={() => void deletion?.ask(row.handle)}>Delete</MenuItem>
							{/if}
						</ActionsMenu>
					{/if}
				</td>
			</tr>
		{/each}

		{#snippet empty()}
			<Empty title="No groups yet" text="Groups organize people. They do not change permissions." />
		{/snippet}
	</ResourceList>

	{#if creating}
		<GroupForm
			bind:open={() => creating !== undefined, (open) => !open && (creating = undefined)}
			copyOf={creating.copyOf}
		/>
	{/if}
	<DeleteGroup
		bind:this={deletion}
		ondeleted={() => {
			void load();
			document.getElementById('main')?.focus();
		}}
	/>
{/if}
