<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { api } from '../api.ts';
	import AuthFrame from './AuthFrame.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	// After `#`, so the browser never sends it as a part of an address.
	const token = location.hash.slice(1);
	let step = $state<'form' | 'unusable' | 'done'>(token ? 'form' : 'unusable');
	let password = $state('');
	let confirmation = $state('');
	let error = $state<{ field: 'password' | 'confirmation'; text: string }>();
	let message = $state('');
	let busy = $state(false);

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		message = '';
		error =
			password.length < 12
				? { field: 'password', text: 'Use at least 12 characters' }
				: password.length > 128
					? { field: 'password', text: 'Use at most 128 characters' }
					: password !== confirmation
						? { field: 'confirmation', text: 'Passwords do not match' }
						: undefined;
		if (error) {
			document.getElementById(error.field)?.focus();
			return;
		}
		busy = true;
		const result = await api('POST', 'auth/reset-password', { newPassword: password, token });
		busy = false;
		if (result.ok) step = 'done';
		else if (result.status === 400) step = 'unusable';
		else if (result.status === 429) message = 'Too many attempts. Wait a minute and try again.';
		else message = result.message;
	}
</script>

<!-- Another link pasted into the same tab changes only the part after `#`. -->
<svelte:window onhashchange={() => location.reload()} />

<AuthFrame step="09" section="Reset password" label="Password" heading="New password.">
	<Card padding={6} class="relative flex flex-col gap-6 sm:p-10">
		<Corners />
		{#if step === 'done'}
			<div role="status">
				<h2 class="text-base font-medium">Password changed</h2>
				<p class="text-muted-foreground">You are signed out on all devices.</p>
			</div>
			<Button size="lg" href="/admin/login" {@attach (node: HTMLElement) => node.focus()}>
				Sign in
				<ArrowRight aria-hidden="true" />
			</Button>
		{:else if step === 'unusable'}
			<div role="alert">
				<h2 class="text-base font-medium">This link does not work</h2>
				<p class="text-muted-foreground">It may have been used, or it is older than 1 hour.</p>
			</div>
			<Button size="lg" href="/admin/forgot-password">Get a new link</Button>
		{:else}
			<form class="flex flex-col gap-6" onsubmit={save} novalidate>
				<div>
					<h2 class="text-base font-medium">Set a new password</h2>
					<p class="text-muted-foreground">This signs you out on all devices.</p>
				</div>
				{#if message}<Alert>{message}</Alert>{/if}
				<Field
					id="password"
					label="New password"
					hint="At least 12 characters."
					error={error?.field === 'password' ? error.text : undefined}
				>
					{#snippet children(control)}
						<Input
							{...control}
							type="password"
							bind:value={password}
							autocomplete="new-password"
							required
						/>
					{/snippet}
				</Field>
				<Field
					id="confirmation"
					label="Confirm password"
					error={error?.field === 'confirmation' ? error.text : undefined}
				>
					{#snippet children(control)}
						<Input
							{...control}
							type="password"
							bind:value={confirmation}
							autocomplete="new-password"
							required
						/>
					{/snippet}
				</Field>
				<Button type="submit" size="lg" disabled={busy}>
					Save password
					<ArrowRight aria-hidden="true" />
				</Button>
			</form>
		{/if}
	</Card>
</AuthFrame>
