<script lang="ts">
	import { api } from '../api.ts';
	import AuthFrame from '../access/AuthFrame.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	/** Where a preview link leads. The person needs no account. */
	let step = $state<'checking' | 'password' | 'gone' | 'failed'>('checking');
	let password = $state('');
	let error = $state('');
	let message = $state('');
	let busy = $state(false);

	// After `#`, so the browser never sends it as a part of an address.
	const token = location.hash.slice(1);
	async function open() {
		if (busy) return;
		busy = true;
		error = message = '';
		const result = await api('POST', 'shared', {
			token,
			...(password && { password }),
		});
		// Back does not return to the check.
		if (result.ok) return location.replace(result.data.href);
		busy = false;
		if (result.status === 404) step = 'gone';
		else if (result.status === 403) step = 'password';
		else if (result.status === 422) {
			error = result.errors[0]?.message ?? result.message;
			document.getElementById('password')?.focus();
		} else {
			message = result.message;
			if (step === 'checking') step = 'failed';
		}
	}
	void open();
</script>

<!-- Another link pasted into the same tab changes only the part after `#`. -->
<svelte:window onhashchange={() => location.reload()} />

<AuthFrame step="07" section="Preview" label="Shared preview" heading="Preview.">
	<Card padding={6} class="relative sm:p-10">
		<Corners />
		{#if step === 'checking'}
			<p class="text-muted-foreground" role="status">Opening the preview…</p>
		{:else if step === 'failed'}
			<div class="flex flex-col gap-6">
				<Alert>{message}</Alert>
				<Button size="lg" onclick={open} disabled={busy}>Try again</Button>
			</div>
		{:else if step === 'gone'}
			<div role="alert">
				<h2 class="text-base font-medium">This link does not work</h2>
				<p class="text-muted-foreground">
					It may have expired or been revoked. Ask the person who sent it for a new one.
				</p>
			</div>
		{:else}
			<form
				class="flex flex-col gap-6"
				novalidate
				onsubmit={(event) => {
					event.preventDefault();
					if (password) void open();
					else {
						error = 'Enter the password';
						document.getElementById('password')?.focus();
					}
				}}
			>
				<div>
					<h2 class="text-base font-medium">This preview has a password</h2>
					<p class="text-muted-foreground">The person who sent the link knows it.</p>
				</div>
				{#if message}<Alert>{message}</Alert>{/if}
				<Field id="password" label="Password" {error}>
					{#snippet children(control)}
						<Input
							{...control}
							{@attach (node: HTMLElement) => node.focus()}
							type="password"
							bind:value={password}
							autocomplete="off"
							maxlength={128}
						/>
					{/snippet}
				</Field>
				<Button type="submit" size="lg" disabled={busy}>Open preview</Button>
			</form>
		{/if}
	</Card>
</AuthFrame>
