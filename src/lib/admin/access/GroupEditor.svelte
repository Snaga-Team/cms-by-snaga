<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type { GroupPerson, GroupView } from '../../server/access/groups-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import AddMembers from './AddMembers.svelte';
	import DeleteGroup from './DeleteGroup.svelte';
	import GroupForm from './GroupForm.svelte';
	import GroupMembers from './GroupMembers.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		/** Only the start: every answer of the server replaces it. */
		view: GroupView;
		back: string;
		onreload: () => void;
	}
	let { view, back, onreload }: Props = $props();

	const idsOf = ({ members }: GroupView) => (members ?? []).map(({ id }) => id);
	let stored = $state.raw(initially(() => view));
	let name = $state(initially(() => view.name));
	let description = $state(initially(() => view.description));
	let ids = $state.raw(initially(() => idsOf(view)));
	let saving = $state(false);
	let removed = $state(false);
	let adding = $state(false);
	let copying = $state(false);
	let leaving = $state.raw<GroupPerson>();
	let confirming = $state(false);
	let failure = $state.raw<Extract<ApiResult<unknown>, { ok: false }>>();
	let deletion: DeleteGroup;

	const may = $derived(stored.may);
	const people = $derived(stored.people);
	const members = $derived(people ? people.filter(({ id }) => ids.includes(id)) : stored.members);
	const regrouped = $derived(
		ids.length !== idsOf(stored).length || idsOf(stored).some((id) => !ids.includes(id)),
	);
	const dirty = $derived(
		!removed &&
			(name.trim() !== stored.name || description.trim() !== stored.description || regrouped),
	);
	const errorOf = (field: string) =>
		failure?.errors.find((error) => error.handle === field)?.message;

	async function save(event?: SubmitEvent) {
		event?.preventDefault();
		if (saving || !dirty) return;
		saving = true;
		failure = undefined;
		const result = await api('PUT', `groups/${stored.handle}`, {
			name,
			description,
			...(regrouped && { members: ids }),
			seen: stored.seen,
		});
		saving = false;
		if (!result.ok) {
			failure = result;
			const first = result.errors[0]?.handle;
			if (first) document.getElementById(`group-${first}`)?.focus();
			return;
		}
		stored = result.data;
		discard();
		toast.success('Group saved');
	}
	function discard() {
		name = stored.name;
		description = stored.description;
		ids = idsOf(stored);
		failure = undefined;
	}

	const labelOf = ({ name, email }: GroupPerson) => name || email || 'This person';
</script>

<PageHeader title={stored.name} context="Groups" {back}>
	<p class="self-center text-xs text-muted-foreground" role="status">
		{saving ? 'Saving…' : dirty ? 'Unsaved changes' : ''}
	</p>
	{#if may.create || may.remove}
		<ActionsMenu label="Group actions" variant="outline">
			{#if may.create}
				<MenuItem onSelect={() => (copying = true)}>Duplicate</MenuItem>
			{/if}
			{#if may.remove}
				<MenuItem danger onSelect={() => void deletion.ask(stored.handle)}>Delete</MenuItem>
			{/if}
		</ActionsMenu>
	{/if}
	<Button variant="outline" onclick={discard} disabled={!dirty || saving}>Discard</Button>
	<Button type="submit" form="group-editor" disabled={!dirty || saving}>Save changes</Button>
</PageHeader>

{#if failure && failure.errors.length === 0}
	<div class="mb-5">
		<Alert title="Your changes are not saved">
			<p>{failure.message}</p>
			{#if failure.status === 409}
				<p>Load the new version and make your changes again.</p>
				<Button variant="outline" size="sm" class="mt-2" onclick={onreload}>
					Load new version
				</Button>
			{/if}
		</Alert>
	</div>
{/if}

<div class="flex flex-col gap-5">
	<Card
		as="form"
		padding={6}
		id="group-editor"
		class="grid gap-4 md:grid-cols-2"
		onsubmit={save}
		novalidate
	>
		<Field id="group-name" label="Group name" error={errorOf('name')}>
			{#snippet children(control)}
				<Input {...control} bind:value={name} readonly={!may.edit} required autocomplete="off" />
			{/snippet}
		</Field>
		<Field id="group-description" label="Description" error={errorOf('description')}>
			{#snippet children(control)}
				<Input {...control} bind:value={description} readonly={!may.edit} autocomplete="off" />
			{/snippet}
		</Field>
	</Card>
	<Card as="section" padding={6}>
		<div class="mb-4 flex items-center justify-between gap-4">
			<h2 id="group-members" tabindex="-1" class="font-display text-2xl font-semibold outline-none">
				Members
			</h2>
			{#if people}
				<Button variant="outline" onclick={() => (adding = true)}>Add members</Button>
			{/if}
		</div>
		<GroupMembers
			{members}
			onremove={people &&
				((person) => {
					leaving = person;
					confirming = true;
				})}
		/>
		<p class="mt-4 text-muted-foreground">
			Roles come from user accounts. Removing a member keeps their account and role.
		</p>
	</Card>
</div>

{#if adding && people}
	<AddMembers
		bind:open={adding}
		group={stored.name}
		people={people.filter(({ id }) => !ids.includes(id))}
		onadd={(added) => (ids = [...ids, ...added])}
	/>
{/if}
{#if copying}<GroupForm bind:open={copying} copyOf={stored} />{/if}
<AlertDialog
	bind:open={confirming}
	title="Remove {leaving && labelOf(leaving)} from {stored.name}?"
	description="They keep the role {leaving?.roles.join(
		', ',
	)} and access to the project. Save changes to apply this."
	confirm="Remove member"
	onconfirm={() => {
		ids = ids.filter((id) => id !== leaving?.id);
		// The row with the focused button is gone.
		setTimeout(() => document.getElementById('group-members')?.focus());
	}}
/>
<DeleteGroup
	bind:this={deletion}
	ondeleted={() => {
		removed = true;
		void goto(back);
	}}
/>
<LeaveGuard {dirty} thing="group" />
