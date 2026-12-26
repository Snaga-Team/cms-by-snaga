<script lang="ts">
	import { goto } from '$app/navigation';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { tick } from 'svelte';
	import { encode } from 'uqr';
	import { api } from '../api.ts';
	import AuthFrame from './AuthFrame.svelte';
	import RecoveryCodes from './RecoveryCodes.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import PinInput from '../ui/PinInput.svelte';

	const back = '/admin/profile/sign-in';
	let step = $state<'password' | 'scan' | 'codes'>('password');
	let password = $state('');
	let code = $state('');
	let setup = $state.raw<{ totpURI: string; backupCodes: string[] }>();
	let busy = $state(false);
	let error = $state('');
	let message = $state('');

	const secret = $derived(
		setup ? (new URL(setup.totpURI).searchParams.get('secret') ?? '').replace(/=/g, '') : '',
	);
	const qr = $derived(setup && encode(setup.totpURI, { border: 2 }));
	const focus = (id: string) => document.getElementById(id)?.focus();
	$effect(() => focus('setup-password'));

	async function start(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		error = message = '';
		const result = await api('POST', 'auth/two-factor/enable', { password });
		busy = false;
		if (result.ok) {
			setup = result.data;
			step = 'scan';
			password = '';
			await tick();
			focus('setup-code');
			return;
		}
		const reason = (result.details as { code?: string } | undefined)?.code;
		if (reason === 'INVALID_PASSWORD') {
			error = 'This is not your password';
			focus('setup-password');
		} else if (reason === 'TOTP_ALREADY_ENABLED') {
			message = 'Two-factor is already on for your account.';
		} else {
			message = failure(result);
		}
	}
	async function enable(event?: SubmitEvent) {
		event?.preventDefault();
		if (busy) return;
		error = message = '';
		if (code.length < 6) {
			error = 'Enter all 6 digits';
			focus('setup-code');
			return;
		}
		busy = true;
		const result = await api('POST', 'auth/two-factor/verify-totp', { code });
		busy = false;
		if (result.ok) {
			step = 'codes';
			await tick();
			focus('setup-title');
			return;
		}
		if ((result.details as { code?: string } | undefined)?.code === 'INVALID_CODE') {
			error = 'This code is wrong. Check the clock of your phone.';
			code = '';
			await tick();
			focus('setup-code');
		} else {
			message = failure(result);
		}
	}
	const failure = ({ status, message }: { status: number; message: string }) =>
		status === 429 ? 'Too many attempts. Wait a few seconds and try again.' : message;
</script>

<AuthFrame
	step="10"
	section="Set up 2FA"
	label="Two-factor"
	heading={step === 'codes' ? 'Save recovery codes.' : 'Set up 2FA.'}
>
	<Card padding={0} class="relative">
		<Corners />
		{#if step === 'password'}
			<form class="flex flex-col gap-6 p-6 sm:p-10" onsubmit={start} novalidate>
				<div>
					<h2 class="text-base font-medium">Confirm that it is you</h2>
					<p class="text-muted-foreground">
						After this, signing in with your password also asks for a code from your phone.
					</p>
				</div>
				{#if message}<Alert>{message}</Alert>{/if}
				<Field id="setup-password" label="Password" {error}>
					{#snippet children(control)}
						<Input
							{...control}
							type="password"
							bind:value={password}
							autocomplete="current-password"
							required
						/>
					{/snippet}
				</Field>
				<Button type="submit" size="lg" disabled={busy}>
					Continue
					<ArrowRight aria-hidden="true" />
				</Button>
			</form>
		{:else if step === 'scan' && qr}
			<form class="flex flex-col gap-6 p-6 sm:p-10" onsubmit={enable} novalidate>
				<div>
					<h2 class="text-base font-medium">Scan the QR code</h2>
					<p class="text-muted-foreground">Use 1Password, Authy or Google Authenticator.</p>
				</div>
				{#if message}<Alert>{message}</Alert>{/if}
				<div class="flex flex-col items-center gap-4 border p-6">
					<!-- Dark on light in both themes: many scanners cannot read it the other way round. -->
					<svg
						viewBox="0 0 {qr.size} {qr.size}"
						class="size-44 bg-white text-black"
						shape-rendering="crispEdges"
						role="img"
						aria-label="QR code with the key below"
					>
						<path
							fill="currentColor"
							d={qr.data
								.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
								.join('')}
						/>
					</svg>
					<Caption tracked>Or enter key</Caption>
					<p class="text-center font-mono text-xs break-words select-all">
						{secret.match(/.{1,4}/g)?.join(' ')}
					</p>
				</div>
				<Field id="setup-code" label="6-digit code from the app" {error}>
					{#snippet children(control)}
						<PinInput {...control} bind:value={code} oncomplete={() => void enable()} />
					{/snippet}
				</Field>
				<Button type="submit" size="lg" disabled={busy}>
					Enable 2FA
					<ArrowRight aria-hidden="true" />
				</Button>
			</form>
		{:else if setup}
			<div class="flex flex-col gap-6 p-6 sm:p-10">
				<div>
					<h2 id="setup-title" tabindex="-1" class="text-base font-medium outline-none">
						Two-factor is on. Save your recovery codes
					</h2>
					<p class="text-muted-foreground">
						They let you in without your phone. Each code works once. You’ll see them only now.
					</p>
				</div>
				<RecoveryCodes codes={setup.backupCodes} />
				<Button size="lg" onclick={() => goto(back)}>
					I’ve saved them
					<ArrowRight aria-hidden="true" />
				</Button>
			</div>
		{/if}
		{#if step !== 'codes'}
			<div class="flex justify-center border-t bg-secondary p-6">
				<Button variant="ghost" href={back}>
					<ArrowLeft aria-hidden="true" />
					Back to sign-in methods
				</Button>
			</div>
		{/if}
	</Card>
</AuthFrame>
