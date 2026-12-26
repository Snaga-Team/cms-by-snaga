<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { api } from '../api.ts';
	import AuthFrame from './AuthFrame.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	let { sendsEmail }: { sendsEmail: boolean } = $props();

	/** The server sends one email a minute to one address. */
	const PAUSE = 60;
	let email = $state('');
	let sent = $state(false);
	let wait = $state(0);
	let busy = $state(false);
	let message = $state('');
	let title = $state<HTMLElement>();

	$effect(() => {
		if (wait <= 0) return;
		const timer = setTimeout(() => (wait -= 1), 1000);
		return () => clearTimeout(timer);
	});

	async function send(event?: SubmitEvent) {
		event?.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		const result = await api('POST', 'auth/request-password-reset', { email });
		busy = false;
		if (result.ok) {
			sent = true;
			wait = PAUSE;
			return;
		}
		message =
			result.status === 429
				? 'Too many attempts. Wait a minute and try again.'
				: result.status === 400
					? 'Enter an email address.'
					: result.message;
	}
	// The form with the focus is gone.
	$effect(() => {
		if (sent) title?.focus();
	});
</script>

<AuthFrame
	step={sent ? '08' : '07'}
	section={sent ? 'Check email' : 'Forgot password'}
	label="Password"
	heading={sent ? 'Check your inbox.' : 'Forgot password?'}
>
	<Card padding={0} class="relative">
		<Corners />
		<div class="flex flex-col gap-6 p-6 sm:p-10">
			{#if !sendsEmail}
				<div>
					<h2 class="text-base font-medium">This site cannot send email</h2>
					<p class="text-muted-foreground">
						Ask the person who runs the server to set up email. Then you can reset your password
						here.
					</p>
				</div>
			{:else if sent}
				<div>
					<h2 class="text-base font-medium" tabindex="-1" bind:this={title}>Request received</h2>
					<p class="text-muted-foreground wrap-anywhere">
						If {email} has an active account, a link is on its way. It works once, for 1 hour. Not there?
						Check spam.
					</p>
				</div>
				{#if message}<Alert>{message}</Alert>{/if}
				<Button variant="outline" size="lg" disabled={busy || wait > 0} onclick={() => send()}>
					{wait > 0
						? `Resend in ${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}`
						: 'Resend'}
				</Button>
			{:else}
				<form class="flex flex-col gap-6" onsubmit={send}>
					<div>
						<h2 class="text-base font-medium">Reset your password</h2>
						<p class="text-muted-foreground">We’ll email you a one-time link.</p>
					</div>
					{#if message}<Alert>{message}</Alert>{/if}
					<Field id="email" label="Email">
						{#snippet children(control)}
							<Input
								{...control}
								name="email"
								type="email"
								bind:value={email}
								autocomplete="username"
								required
							/>
						{/snippet}
					</Field>
					<Button type="submit" size="lg" disabled={busy}>
						Send reset link
						<ArrowRight aria-hidden="true" />
					</Button>
				</form>
			{/if}
		</div>
		<div class="flex justify-center border-t bg-secondary p-6">
			<Button variant="ghost" href="/admin/login">
				<ArrowLeft aria-hidden="true" />
				Back to sign in
			</Button>
		</div>
	</Card>
</AuthFrame>
