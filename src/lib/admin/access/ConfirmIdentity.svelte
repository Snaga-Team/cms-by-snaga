<script lang="ts">
	import { onDestroy } from 'svelte';
	import { api } from '../api.ts';
	import { cancelPasskey, usePasskey } from './passkeys.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		/** What the button does. */
		action: string;
		destructive?: boolean;
		/** Otherwise a passkey confirms. */
		hasPassword: boolean;
		/** Runs after the confirmation. Returns what went wrong, or nothing when it is done. */
		onconfirmed: (password: string) => Promise<string | undefined>;
	}
	let {
		open = $bindable(),
		title,
		description,
		action,
		destructive,
		hasPassword,
		onconfirmed,
	}: Props = $props();

	let password = $state('');
	let error = $state('');
	let message = $state('');
	let busy = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		error = message = '';
		message = (await run()) ?? '';
		busy = false;
		if (error) document.getElementById('confirm-password')?.focus();
		else if (!message) open = false;
	}
	async function run(): Promise<string | undefined> {
		const key = hasPassword ? undefined : await usePasskey();
		if (key && !key.ok) return key.message;
		const proof = key ? { passkey: key.answer } : { password };
		const result = await api('POST', 'profile/confirm', proof);
		if (result.ok) return onconfirmed(password);
		if (result.status !== 422) return result.message;
		if (!hasPassword) return 'This passkey is not yours. Use another one.';
		error = 'This is not your password';
		return undefined;
	}
	onDestroy(cancelPasskey);
</script>

<Dialog bind:open {title} {description}>
	<form id="confirm-form" class="flex flex-col gap-6" onsubmit={submit} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		{#if hasPassword}
			<Field id="confirm-password" label="Your password" {error}>
				{#snippet children(control)}
					<Input
						{...control}
						type="password"
						bind:value={password}
						autocomplete="current-password"
						data-autofocus
						required
					/>
				{/snippet}
			</Field>
		{:else}
			<p>Your browser will ask for a passkey you already use.</p>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			type="submit"
			form="confirm-form"
			variant={destructive ? 'destructive' : 'primary'}
			disabled={busy}
		>
			{action}
		</Button>
	{/snippet}
</Dialog>
