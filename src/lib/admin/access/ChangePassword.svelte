<script lang="ts">
	import { onDestroy } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { api } from '../api.ts';
	import { cancelPasskey, usePasskey } from './passkeys.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	/** The parent makes a new dialog for every opening. */
	interface Props {
		open: boolean;
		/** The account has only passkeys, and one of them confirms. */
		first?: boolean;
		onsaved?: () => void;
	}
	let { open = $bindable(), first = false, onsaved }: Props = $props();

	let values = $state({ current: '', next: '', confirmation: '' });
	let error = $state<{ field: keyof typeof values; text: string }>();
	let message = $state('');
	let busy = $state(false);

	const allFields = [
		{ field: 'current', label: 'Current password', autocomplete: 'current-password' },
		{ field: 'next', label: 'New password', autocomplete: 'new-password' },
		{ field: 'confirmation', label: 'Confirm new password', autocomplete: 'new-password' },
	] as const;
	const fields = $derived(first ? allFields.slice(1) : allFields);
	onDestroy(cancelPasskey);

	function check(): typeof error {
		if (!first && !values.current) return { field: 'current', text: 'Enter your current password' };
		if (values.next.length < 12) return { field: 'next', text: 'Use at least 12 characters' };
		if (values.next.length > 128) return { field: 'next', text: 'Use at most 128 characters' };
		if (values.next !== values.confirmation) {
			return { field: 'confirmation', text: 'Passwords do not match' };
		}
		return undefined;
	}

	async function setFirst(): Promise<string | undefined> {
		const key = await usePasskey();
		if (!key.ok) return key.message;
		const confirmed = await api('POST', 'profile/confirm', { passkey: key.answer });
		if (!confirmed.ok) return confirmed.message;
		const saved = await api('POST', 'profile/password', { password: values.next });
		return saved.ok ? undefined : saved.message;
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		message = '';
		error = check();
		if (!error && first) {
			busy = true;
			message = (await setFirst()) ?? '';
			busy = false;
			if (!message) {
				open = false;
				toast.success('Password set');
				onsaved?.();
			}
			return;
		}
		if (!error) {
			busy = true;
			const result = await api('POST', 'auth/change-password', {
				currentPassword: values.current,
				newPassword: values.next,
				revokeOtherSessions: true,
			});
			busy = false;
			if (result.ok) {
				open = false;
				toast.success('Password changed', { description: 'Your other devices are signed out.' });
				return;
			}
			const code = (result.details as { code?: string } | undefined)?.code;
			if (code === 'INVALID_PASSWORD') {
				error = { field: 'current', text: 'This is not your current password' };
			} else {
				message =
					result.status === 429
						? 'Too many attempts. Wait a minute and try again.'
						: result.message;
			}
		}
		if (error) document.getElementById(`password-${error.field}`)?.focus();
	}
</script>

<Dialog
	bind:open
	title={first ? 'Set password' : 'Change password'}
	description={first
		? 'Your browser will ask for your passkey to confirm that it is you.'
		: 'You stay signed in here. All your other devices are signed out.'}
>
	<form id="password-form" class="flex flex-col gap-6" onsubmit={save} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		{#each fields as { field, label, autocomplete }, index (field)}
			<Field
				id="password-{field}"
				{label}
				error={error?.field === field ? error.text : undefined}
				hint={field === 'next' ? 'At least 12 characters.' : undefined}
			>
				{#snippet children(control)}
					<Input
						{...control}
						type="password"
						bind:value={values[field]}
						{autocomplete}
						data-autofocus={index === 0 ? true : undefined}
						required
					/>
				{/snippet}
			</Field>
		{/each}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="password-form" disabled={busy}>
			{first ? 'Set password' : 'Change password'}
		</Button>
	{/snippet}
</Dialog>
