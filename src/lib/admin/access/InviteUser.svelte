<script lang="ts">
	import type { InvitationLink } from '../../server/access/users-types.ts';
	import { api, type FieldError } from '../api.ts';
	import { formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import CopyField from '../ui/CopyField.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import MultiSelect from '../ui/MultiSelect.svelte';
	import Select from '../ui/Select.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		roles: { handle: string; title: string }[];
		/** Undefined: the person may not manage members. */
		groups?: { handle: string; name: string }[];
		email?: string;
		/** Already made: the dialog only shows it. */
		link?: InvitationLink;
		oninvited: () => void;
	}
	let { open = $bindable(), roles, groups, email: address = '', link, oninvited }: Props = $props();

	// The parent makes a new dialog for every opening.
	let email = $state(initially(() => address));
	let role = $state('');
	let joins = $state<string[]>([]);
	let made = $state(initially(() => link));
	let busy = $state(false);
	let message = $state('');
	let errors = $state<FieldError[]>([]);
	const errorOf = (handle: string) => errors.find((error) => error.handle === handle)?.message;

	async function invite(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		message = '';
		errors = role ? [] : [{ handle: 'role', message: 'Choose a role' }];
		if (errors.length === 0) {
			busy = true;
			const result = await api('POST', 'users/invitations', {
				email,
				role,
				...(groups && { groups: joins }),
			});
			busy = false;
			if (result.ok) {
				made = result.data;
				oninvited();
				return;
			}
			errors = result.errors;
			message = result.errors.length > 0 ? '' : result.message;
		}
		const first = errors[0]?.handle;
		if (first) document.getElementById(`invite-${first}`)?.focus();
	}
</script>

<Dialog
	bind:open
	title={made?.email === 'sent' ? 'Invitation sent' : made ? 'Invitation link' : 'Invite user'}
	description={made
		? `${made.email === 'sent' ? `We emailed this link to ${email}.` : `Send this link to ${email}.`} It is shown only now, works once and expires on ${formatDate(made.expires)}.`
		: 'The person gets a link. It can be used once to set a password. Access starts after that.'}
>
	{#if made}
		{#if made.email === 'failed'}
			<div class="mb-6">
				<Alert title="The email was not sent">
					The invitation works. Copy the link, or create a new one later to try the email again.
				</Alert>
			</div>
		{/if}
		<CopyField id="invite-link" label="Link" value={made.link} />
	{:else}
		<form id="invite-form" class="flex flex-col gap-6" onsubmit={invite} novalidate>
			{#if message}<Alert>{message}</Alert>{/if}
			<Field id="invite-email" label="Email" error={errorOf('email')}>
				{#snippet children(control)}
					<Input
						{...control}
						type="email"
						bind:value={email}
						data-autofocus
						required
						autocomplete="off"
					/>
				{/snippet}
			</Field>
			<Field
				id="invite-role"
				label="Role"
				error={errorOf('role')}
				hint={roles.length > 0
					? 'The role controls access to sites.'
					: 'There is no role that you may give. Create one first or ask an administrator.'}
			>
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={role}
						options={roles.map(({ handle, title }) => ({ value: handle, label: title }))}
						placeholder="Choose a role"
						disabled={roles.length === 0}
					/>
				{/snippet}
			</Field>
			{#if groups && groups.length > 0}
				<Field
					id="invite-groups"
					label="Groups (optional)"
					error={errorOf('groups')}
					hint="Groups organize people and do not change access."
				>
					{#snippet children(control)}
						<MultiSelect
							{...control}
							bind:value={joins}
							options={groups.map(({ handle, name }) => ({ value: handle, label: name }))}
							placeholder="No groups"
						/>
					{/snippet}
				</Field>
			{/if}
		</form>
	{/if}
	{#snippet footer()}
		{#if made}
			<Button variant="outline" onclick={() => (open = false)}>Done</Button>
		{:else}
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button type="submit" form="invite-form" disabled={busy}>Create invitation</Button>
		{/if}
	{/snippet}
</Dialog>
