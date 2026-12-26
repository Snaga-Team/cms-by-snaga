<script lang="ts">
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import { toast } from 'svelte-sonner';
	import type { InvitationLink, UserList, UserRow } from '../../server/access/users-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count, formatAgo } from '../format.ts';
	import { statuses } from './users.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Select from '../ui/Select.svelte';
	import AccountActions from './AccountActions.svelte';
	import InviteUser from './InviteUser.svelte';
	import Restricted from '../Restricted.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';

	let { me }: { me: string } = $props();

	let result = $state<ApiResult<UserList>>();
	let search = $state('');
	let status = $state('');
	let role = $state('');
	/** Undefined: closed. A link opens the dialog on its last step. */
	let inviting = $state<{ email?: string; link?: InvitationLink }>();
	let revoking = $state.raw<UserRow>();
	let confirming = $state(false);
	let actions = $state<AccountActions>();

	const all = $derived(result?.ok ? result.data.rows : []);
	/** The answer has no groups for someone who may not see them. */
	const showGroups = $derived(all.some(({ groups }) => groups !== undefined));
	const invite = $derived(result?.ok ? result.data.invite : undefined);
	const roleOptions = $derived(
		[...new Map(all.flatMap(({ roles }) => roles.map((r) => [r.handle, r.title])))]
			.map(([value, label]) => ({ value, label }))
			.sort((a, b) => a.label.localeCompare(b.label, 'en')),
	);
	const rows = $derived(
		all.filter(
			(row) =>
				`${row.name} ${row.email ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()) &&
				(!status || row.status === status) &&
				(!role || row.roles.some(({ handle }) => handle === role)),
		),
	);
	const hasMenu = ({ may }: UserRow) =>
		may ? Object.values(may).includes(true) : invite !== undefined;
	const labelOf = (row: UserRow) => row.name || row.email || 'Invited user';

	async function load() {
		const next = await api('GET', 'users');
		// After a change the list stays on the screen while the new one loads.
		result = next;
	}
	function retry() {
		result = undefined;
		void load();
	}
	void load();

	function clear() {
		search = status = role = '';
	}

	async function renew(row: UserRow) {
		const made = await api('POST', `users/invitations/${row.id}`);
		if (made.ok) inviting = { email: row.email, link: made.data };
		else toast.error('The link was not created', { description: reason(made) });
		void load();
	}

	async function revoke(row: UserRow) {
		const revoked = await api('DELETE', `users/invitations/${row.id}`);
		if (revoked.ok) toast.success('Invitation revoked');
		else toast.error('The invitation was not revoked', { description: reason(revoked) });
		void load();
	}
	const reason = ({ status, message }: { status: number; message: string }) =>
		status === 404 ? 'It was already accepted or revoked.' : message;
</script>

{#if result?.status === 404}
	<!-- The section is open, but the role gives no right to see users. -->
	<Restricted />
{:else}
	<PageHeader title="Users" context="Users">
		{#if invite}
			<Button onclick={() => (inviting = {})}>
				<Plus aria-hidden="true" />
				Invite user
			</Button>
		{/if}
	</PageHeader>
	{#if invite && !invite.sendsEmail}
		<div class="mb-6">
			<Alert variant="warning" title="Invitations cannot be sent by email">
				Email is not set up on this site. You can still invite a person: create an invitation, then
				copy the link and send it yourself.
			</Alert>
		</div>
	{/if}
	<ResourceList
		label="Users"
		things="users"
		{result}
		onretry={retry}
		shown={rows.length}
		{search}
		placeholder="Search users…"
		onsearch={(value) => (search = value)}
		columns={showGroups ? 6 : 5}
		narrowed={{ active: true, by: 'filters', clear }}
		total={count(rows.length, 'user')}
	>
		{#snippet toolbar()}
			<Select
				bind:value={status}
				options={Object.entries(statuses).map(([value, label]) => ({ value, label }))}
				placeholder="Status"
				emptyLabel="Any status"
				aria-label="Status"
				class="w-35"
			/>
			<Select
				bind:value={role}
				options={roleOptions}
				placeholder="Role"
				emptyLabel="Any role"
				aria-label="Role"
				class="w-35"
			/>
		{/snippet}
		{#snippet head()}
			<th>Name</th>
			<th>Status</th>
			<th>Role</th>
			{#if showGroups}<th>Groups</th>{/if}
			<th>Last login</th>
			<th><span class="sr-only">Actions</span></th>
		{/snippet}
		{#each rows as row (row.id)}
			<tr class="hover:bg-secondary">
				<td class="w-2/5">
					{#if row.may}
						<a href="/admin/users/{row.id}" class="font-medium hover:underline">{row.name}</a>
					{:else}
						<p class="font-medium">{labelOf(row)}</p>
					{/if}
					{#if row.name && row.email}
						<p class="font-mono text-xs text-muted-foreground">{row.email}</p>
					{/if}
				</td>
				<td>
					<Badge class={row.status === 'active' ? '' : 'border-transparent bg-secondary'}>
						{statuses[row.status]}
					</Badge>
				</td>
				<td class="text-muted-foreground">
					{row.roles.map(({ title }) => title).join(', ') || '—'}
				</td>
				{#if showGroups}
					<td class="text-muted-foreground">
						{row.groups?.map(({ name }) => name).join(', ') || '—'}
					</td>
				{/if}
				<Caption as="td">
					{row.lastLogin ? formatAgo(row.lastLogin) : '—'}
				</Caption>
				<td class="text-right">
					{#if hasMenu(row)}
						<ActionsMenu label="Actions for {labelOf(row)}">
							{#if row.may}
								<MenuItem onSelect={() => void goto(`/admin/users/${row.id}`)}>Edit</MenuItem>
								{#if row.may.disable}
									<MenuItem
										onSelect={() =>
											actions?.ask(row, row.status === 'disabled' ? 'enable' : 'disable')}
									>
										{row.status === 'disabled' ? 'Enable account' : 'Disable account'}
									</MenuItem>
								{/if}
								{#if row.may.remove && row.status === 'disabled'}
									<MenuSeparator />
									<MenuItem danger onSelect={() => actions?.askDelete(row)}>Delete user</MenuItem>
								{/if}
							{:else}
								<MenuItem onSelect={() => renew(row)}>New link</MenuItem>
								<MenuItem
									danger
									onSelect={() => {
										revoking = row;
										confirming = true;
									}}
								>
									Revoke invitation
								</MenuItem>
							{/if}
						</ActionsMenu>
					{/if}
				</td>
			</tr>
		{/each}
	</ResourceList>

	{#if inviting && invite}
		<InviteUser
			bind:open={() => inviting !== undefined, (open) => !open && (inviting = undefined)}
			roles={invite.roles}
			groups={invite.groups}
			email={inviting.email}
			link={inviting.link}
			oninvited={load}
		/>
	{/if}
	<AccountActions bind:this={actions} {me} ondone={load} />
	<AlertDialog
		bind:open={confirming}
		destructive
		title="Revoke invitation?"
		description="The link for {revoking?.email} will stop working. You can invite this person again."
		confirm="Revoke invitation"
		onconfirm={() => revoking && revoke(revoking)}
	/>
{/if}
