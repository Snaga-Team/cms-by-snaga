<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type { UserView } from '../../server/access/users-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count, formatAgo } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import MultiSelect from '../ui/MultiSelect.svelte';
	import Select from '../ui/Select.svelte';
	import AccountActions from './AccountActions.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import { initially } from '../initially.ts';

	/** `view` is only the start: every answer of the server replaces it. */
	let { view, me }: { view: UserView; me: string } = $props();

	const groupsOf = ({ groups }: UserView) => (groups ?? []).map(({ handle }) => handle);
	const roleOf = ({ roles }: UserView) => roles[0]?.handle ?? '';
	let stored = $state.raw(initially(() => view));
	let name = $state(initially(() => view.name));
	let role = $state(initially(() => roleOf(view)));
	let groups = $state(initially(() => groupsOf(view)));
	let saving = $state(false);
	let removed = $state(false);
	let failure = $state.raw<Extract<ApiResult<unknown>, { ok: false }>>();
	let actions = $state<AccountActions>()!;

	const may = $derived(stored.may);
	const details = $derived(stored.private);
	const disabled = $derived(stored.status === 'disabled');
	const renamed = $derived(name.trim() !== stored.name);
	const moved = $derived(role !== roleOf(stored));
	const joins = $derived(groups.filter((handle) => !groupsOf(stored).includes(handle)));
	const leaves = $derived(groupsOf(stored).filter((handle) => !groups.includes(handle)));
	const dirty = $derived(!removed && (renamed || moved || joins.length > 0 || leaves.length > 0));
	const errorOf = (field: string) =>
		failure?.errors.find((error) => error.handle === field)?.message;

	async function save(event?: SubmitEvent) {
		event?.preventDefault();
		if (saving || !dirty) return;
		saving = true;
		failure = undefined;
		const result = await api('PUT', `users/${stored.id}`, {
			...(renamed && { name }),
			...(moved && { role }),
			joins,
			leaves,
		});
		saving = false;
		if (!result.ok) {
			failure = result;
			const first = result.errors[0]?.handle;
			if (first) document.getElementById(`user-${first}`)?.focus();
			return;
		}
		stored = result.data;
		discard();
		toast.success('User saved');
		// The own name and menu may have changed.
		if (stored.id === me) await invalidateAll();
	}
	function discard() {
		name = stored.name;
		role = roleOf(stored);
		groups = groupsOf(stored);
		failure = undefined;
	}

	function done(next: UserView | undefined) {
		if (next) {
			// Unsaved edits stay.
			stored = next;
			return;
		}
		removed = true;
		void goto('/admin/users');
	}

	const headingClass = 'font-display text-2xl font-semibold';
	const valueClass = 'mt-1.5 text-base font-medium wrap-anywhere';
</script>

<PageHeader title={stored.name} context="Users" back="/admin/users">
	<p class="self-center text-xs text-muted-foreground" role="status">
		{saving ? 'Saving…' : dirty ? 'Unsaved changes' : ''}
	</p>
	{#if disabled && may.remove}
		<ActionsMenu label="User actions" variant="outline">
			<MenuItem danger onSelect={() => actions.askDelete(stored)}>Delete user</MenuItem>
		</ActionsMenu>
	{/if}
	{#if may.edit || may.assignRole || stored.groupChoices}
		<Button variant="outline" onclick={discard} disabled={!dirty || saving}>Discard</Button>
		<Button type="submit" form="user-form" disabled={!dirty || saving}>Save changes</Button>
	{/if}
</PageHeader>

{#if failure && failure.errors.length === 0}
	<div class="mb-5"><Alert title="Your changes are not saved">{failure.message}</Alert></div>
{/if}

<div class="flex flex-col gap-5">
	<Card as="form" padding={6} id="user-form" onsubmit={save} novalidate>
		<div class="mb-4 flex items-center justify-between gap-4">
			<h2 class={headingClass}>Account details</h2>
			<Badge class={disabled ? 'border-transparent bg-secondary' : ''}>
				{disabled ? 'Disabled' : 'Active'}
			</Badge>
		</div>
		<div class="grid gap-4 md:grid-cols-2">
			<Field id="user-name" label="Full name" error={errorOf('name')}>
				{#snippet children(control)}
					<Input {...control} bind:value={name} readonly={!may.edit} required autocomplete="off" />
				{/snippet}
			</Field>
			{#if details}
				<dl>
					<dt class="text-muted-foreground">Email</dt>
					<dd class={valueClass}>{details.email}</dd>
				</dl>
			{/if}
		</div>
		<h2 class={[headingClass, 'mt-4 mb-4 border-t pt-4']}>Project access</h2>
		<div class="grid gap-4 md:grid-cols-2">
			{#if stored.choices}
				<Field
					id="user-role"
					label="Role"
					error={errorOf('role')}
					hint="The role controls access to sites and collections."
				>
					{#snippet children(control)}
						<Select
							{...control}
							bind:value={role}
							options={stored.choices!.map(({ handle, title }) => ({
								value: handle,
								label: title,
							}))}
							placeholder="Choose a role"
						/>
					{/snippet}
				</Field>
			{:else}
				<dl>
					<dt class="text-muted-foreground">Role</dt>
					<dd class={valueClass}>
						{stored.roles.map(({ title }) => title).join(', ') || 'No role'}
					</dd>
				</dl>
			{/if}
			{#if stored.groupChoices && stored.groupChoices.length > 0}
				<Field
					id="user-groups"
					label="Groups"
					error={errorOf('groups')}
					hint="Groups organize people and do not change access."
				>
					{#snippet children(control)}
						<MultiSelect
							{...control}
							bind:value={groups}
							options={stored.groupChoices!.map(({ handle, name }) => ({
								value: handle,
								label: name,
							}))}
							placeholder="No groups"
						/>
					{/snippet}
				</Field>
			{:else if stored.groups}
				<dl>
					<dt class="text-muted-foreground">Groups</dt>
					<dd class={valueClass}>
						{stored.groups.map(({ name }) => name).join(', ') || 'None'}
					</dd>
				</dl>
			{/if}
		</div>
	</Card>
	<Card as="section" padding={6}>
		<h2 class={headingClass}>Account security</h2>
		<div class="mt-4 flex flex-wrap items-end justify-between gap-4">
			{#if details}
				<dl class="grid grow gap-4 md:grid-cols-2">
					<div>
						<dt class="text-muted-foreground">Last login</dt>
						<dd class={valueClass}>
							{details.lastLogin ? formatAgo(details.lastLogin) : 'Not known'}
						</dd>
					</div>
					<div>
						<dt class="text-muted-foreground">Active sessions</dt>
						<dd class={valueClass}>
							{details.sessions ? count(details.sessions, 'device') : 'None'}
						</dd>
					</div>
				</dl>
			{/if}
			<div class="flex flex-wrap gap-2">
				{#if may.endSessions && details && details.sessions > 0}
					<Button variant="outline" onclick={() => actions.ask(stored, 'end-sessions')}>
						Sign out all sessions
					</Button>
				{/if}
				{#if may.disable}
					<Button
						variant="outline"
						onclick={() => actions.ask(stored, disabled ? 'enable' : 'disable')}
					>
						{disabled ? 'Enable account' : 'Disable account'}
					</Button>
				{/if}
			</div>
		</div>
	</Card>
</div>

<AccountActions bind:this={actions} {me} ondone={done} />
<LeaveGuard {dirty} thing="user" />
