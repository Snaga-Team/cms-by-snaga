<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import { tick } from 'svelte';
	import { api } from '../api.ts';
	import AuthFrame from './AuthFrame.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Corners from '../ui/Corners.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import PinInput from '../ui/PinInput.svelte';

	interface Props {
		onsignedin: () => void;
		/** The sign-in ended: too many wrong codes, or 10 minutes passed. */
		onrestart: (message: string) => void;
	}
	let { onsignedin, onrestart }: Props = $props();

	let recovery = $state(false);
	let code = $state('');
	let trust = $state(false);
	let busy = $state(false);
	let error = $state('');
	let message = $state('');

	const focusCode = () => document.getElementById('code')?.focus();
	$effect(focusCode);

	async function verify(event?: SubmitEvent) {
		event?.preventDefault();
		if (busy) return;
		error = message = '';
		if (recovery ? !code.trim() : code.length < 6) {
			error = recovery ? 'Enter a recovery code' : 'Enter all 6 digits';
			focusCode();
			return;
		}
		busy = true;
		const result = recovery
			? await api('POST', 'auth/two-factor/verify-backup-code', { code: normalize(code) })
			: await api('POST', 'auth/two-factor/verify-totp', { code, trustDevice: trust });
		if (result.ok) {
			onsignedin();
			return;
		}
		busy = false;
		const reason = (result.details as { code?: string } | undefined)?.code;
		if (reason === 'INVALID_CODE' || reason === 'INVALID_BACKUP_CODE') {
			error = recovery
				? 'This code is wrong or was already used'
				: 'This code is wrong. Codes change every 30 seconds.';
			code = '';
			await tick();
			focusCode();
		} else if (reason === 'ACCOUNT_TEMPORARILY_LOCKED') {
			message = 'Too many wrong codes. Wait 15 minutes and try again.';
		} else if (result.status === 429) {
			message = 'Too many attempts. Wait a few seconds and try again.';
		} else if (reason === 'ACCOUNT_DISABLED') {
			onrestart(result.message);
		} else if (result.status === 401 || result.status === 400) {
			onrestart('Too many wrong codes, or the time is up. Sign in again.');
		} else {
			message = result.message;
		}
	}
	/** Typed by hand from paper: capitals, spaces or no hyphen. */
	function normalize(text: string): string {
		const letters = text.toLowerCase().replace(/[^a-z0-9]/g, '');
		return `${letters.slice(0, 4)}-${letters.slice(4)}`;
	}
	async function change() {
		recovery = !recovery;
		code = error = message = '';
		await tick();
		focusCode();
	}
</script>

<AuthFrame
	step={recovery ? '04' : '03'}
	section={recovery ? 'Recovery code' : 'Two-factor'}
	label="Two-factor"
	heading={recovery ? 'Recovery code.' : 'Enter the code.'}
	decoratedRight={false}
>
	<Card padding={0} class="relative">
		<Corners />
		<form class="flex flex-col gap-6 p-6 sm:p-10" onsubmit={verify} novalidate>
			<div>
				<h2 class="text-base font-medium">
					{recovery ? 'Enter a recovery code' : 'Two-factor authentication'}
				</h2>
				<p class="text-muted-foreground">
					{recovery
						? 'You saved these codes when you turned two-factor on.'
						: 'Enter the code from your authenticator app.'}
				</p>
			</div>
			{#if message}<Alert>{message}</Alert>{/if}
			{#if recovery}
				<Field
					id="code"
					label="Recovery code"
					{error}
					hint="Format xxxx-xxxx, not case sensitive. It works once."
				>
					{#snippet children(control)}
						<Input
							{...control}
							bind:value={code}
							autocomplete="off"
							autocapitalize="none"
							spellcheck="false"
						/>
					{/snippet}
				</Field>
			{:else}
				<Field id="code" label="6-digit code" {error}>
					{#snippet children(control)}
						<PinInput {...control} bind:value={code} oncomplete={() => void verify()} />
					{/snippet}
				</Field>
				<CheckboxRow bind:checked={trust}>Trust this device for 30 days</CheckboxRow>
			{/if}
			<Button type="submit" size="lg" disabled={busy}>
				Verify
				<ArrowRight aria-hidden="true" />
			</Button>
		</form>
		<div class="flex justify-center border-t bg-secondary p-6">
			<Button variant="ghost" onclick={change}>
				{#if recovery}
					<ArrowLeft aria-hidden="true" />
					Back to authenticator code
				{:else}
					<KeyRound aria-hidden="true" />
					Use recovery code
				{/if}
			</Button>
		</div>
	</Card>
</AuthFrame>
