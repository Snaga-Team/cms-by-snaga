<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import type { RoleList, RoleRow } from '../../server/access/roles-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import DeleteRole from './DeleteRole.svelte';
	import { page } from '$app/state';
	import Groups from './Groups.svelte';
	import Restricted from '../Restricted.svelte';
	import RoleForm from './RoleForm.svelte';
	import RoleTabs from './RoleTabs.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	let result = $state<ApiResult<RoleList>>();
	let search = $state('');
	/** Undefined: closed. An empty handle makes a role from scratch. */
	let creating = $state<{ copyOf: string }>();
	let deleting = $state.raw<RoleRow>();
	let deletion = $state<DeleteRole>();

	const all = $derived(result?.ok ? result.data.rows : []);
	const may = $derived(result?.ok ? result.data.may : undefined);
	const rows = $derived(
		all.filter(({ title, handle, description }) =>
			`${title} ${handle} ${description}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const columns = $derived(may?.viewUsers === false ? 5 : 6);

	async function load() {
		result = undefined;
		result = await api('GET', 'roles');
	}
	void load();
</script>

{#if result?.status === 404}
	<!-- The section is open, but the role gives no right to see roles. Maybe it does for groups. -->
	{#if page.url.searchParams.has('tab')}<Restricted />{:else}<Groups />{/if}
{:else}
	<PageHeader title="Roles & groups" context="Users">
		{#if may?.create}
			<Button onclick={() => (creating = { copyOf: '' })}>
				<Plus aria-hidden="true" />
				New role
			</Button>
		{/if}
	</PageHeader>
	<ResourceList
		label="Roles"
		things="roles"
		{result}
		onretry={load}
		shown={rows.length}
		{search}
		placeholder="Search roles…"
		onsearch={(value) => (search = value)}
		{columns}
		narrowed={{ active: true, clear: () => (search = '') }}
		total={count(rows.length, 'role')}
	>
		{#snippet toolbar()}
			{#if may?.groups}<RoleTabs current="roles" />{/if}
		{/snippet}
		{#snippet head()}
			<th>Role</th>
			{#if columns === 6}<th>Users</th>{/if}
			<th>Access</th>
			<th>Description</th>
			<th>Updated</th>
			<th><span class="sr-only">Actions</span></th>
		{/snippet}
		{#each rows as row (row.handle)}
			<tr class="relative hover:bg-secondary">
				<td>
					<RowLink href="/admin/roles/{row.handle}" class="font-medium">
						{row.title}
					</RowLink>
					<p class="font-mono text-xs text-muted-foreground">{row.handle}</p>
				</td>
				{#if columns === 6}<td>{row.users}</td>{/if}
				<td class="text-muted-foreground">{row.builtIn ? 'Full' : 'Custom'}</td>
				<td class="w-2/5 max-w-0 min-w-60 text-muted-foreground">
					<p class="truncate" title={row.description}>{row.description}</p>
				</td>
				<Caption as="td">
					{row.updated ? formatAgo(row.updated) : '—'}
				</Caption>
				<td class="text-right">
					{#if !row.builtIn && (may?.copy || may?.remove)}
						<!-- Above the link of the row. -->
						<ActionsMenu label="Actions for {row.title}" class="relative z-1">
							{#if may.copy}
								<MenuItem onSelect={() => (creating = { copyOf: row.handle })}>Duplicate</MenuItem>
							{/if}
							{#if may.remove}
								<MenuItem
									danger
									onSelect={() => {
										deleting = row;
										deletion?.ask();
									}}
								>
									Delete
								</MenuItem>
							{/if}
						</ActionsMenu>
					{/if}
				</td>
			</tr>
		{/each}
	</ResourceList>

	{#if creating}
		<RoleForm
			bind:open={() => creating !== undefined, (open) => !open && (creating = undefined)}
			sources={creating.copyOf ? all.filter(({ builtIn }) => !builtIn) : undefined}
			copyOf={creating.copyOf}
		/>
	{/if}
	<DeleteRole
		bind:this={deletion}
		role={deleting ?? { handle: '', title: '', users: undefined }}
		ondeleted={load}
	/>
{/if}
