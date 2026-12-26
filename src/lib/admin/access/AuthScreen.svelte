<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Building2 from '@lucide/svelte/icons/building-complex';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import type { SsoView } from '../../server/access/sso.ts';
	import { api, type FieldError } from '../api.ts';
	import AuthFrame from './AuthFrame.svelte';
	import { createPasskey, supportsPasskeys } from './passkeys.ts';
	import PasskeyStep from './PasskeyStep.svelte';
	import SecondStep from './SecondStep.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		mode: 'login' | 'setup' | 'invite';
		siteName: string;
		sso: SsoView | undefined;
		returnTo: string;
	}
	let { mode, siteName, sso, returnTo }: Props = $props();
	/** Makes a new account. */
	const setup = $derived(mode !== 'login');

	let invitation = $state<'checking' | 'open' | 'unusable' | 'failed'>('checking');
	const text = $derived(
		mode === 'invite'
			? {
					step: '06',
					section: 'Invite',
					label: 'Invite',
					heading: invitation === 'unusable' ? 'Invitation.' : 'You’re invited.',
					title: `You’ve been invited to ${siteName}`,
					note: 'Create your account to accept the invite.',
					submit: 'Accept invite',
				}
			: mode === 'setup'
				? {
						step: '00',
						section: 'First run',
						label: 'First run',
						heading: 'Set up Snaga.',
						title: 'Create admin account',
						note: `Owner of ${location.host}`,
						submit: 'Create admin',
					}
				: {
						step: '01',
						section: 'Sign in',
						label: 'Control panel',
						heading: 'Sign in to Snaga.',
						title: 'Welcome back',
						note: `Sign in to ${location.host}`,
						submit: 'Sign in',
					},
	);

	let step = $state<'form' | 'passkey' | 'code'>('form');
	let code = $state('');
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let confirmation = $state('');
	let busy = $state(false);
	let message = $state('');
	let errors = $state<FieldError[]>([]);
	let form = $state<HTMLFormElement>()!;

	// After `#`, so the browser never sends it as a part of an address.
	const token = location.hash.slice(1);
	async function checkInvitation() {
		invitation = 'checking';
		const result = await api('POST', 'invite', { token });
		if (result.ok) email = result.data.email;
		else message = result.message;
		invitation = result.ok ? 'open' : result.status === 404 ? 'unusable' : 'failed';
	}
	if (initially(() => mode) === 'invite') void checkInvitation();

	const errorOf = (handle: string) => errors.find((error) => error.handle === handle)?.message;

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		message = '';
		errors = [];
		if (setup && password !== confirmation) {
			showErrors([{ handle: 'confirmation', message: 'Passwords do not match' }]);
			return;
		}
		busy = true;
		const created = setup ? await createAccount() : undefined;
		const failure = created ?? (await signIn());
		if (step === 'code') return;
		// The invitation is used up by now, so the form cannot be sent again.
		if (failure !== undefined && created === undefined && mode === 'invite') {
			location.assign('/admin/login');
			return;
		}
		if (failure === undefined) {
			enter();
			return;
		}
		busy = false;
		message = failure;
	}

	/** A full load: the server decides what the new session may see. */
	const enter = () => location.assign(returnTo);
	function backToForm(text = '') {
		step = 'form';
		busy = false;
		password = '';
		message = text;
	}

	/** Accepts the invitation without a password. */
	async function acceptWithPasskey() {
		if (busy) return;
		busy = true;
		message = '';
		errors = [];
		const failure = await registerPasskey();
		if (failure === undefined) {
			enter();
			return;
		}
		busy = false;
		message = failure;
	}
	async function registerPasskey(): Promise<string | undefined> {
		const options = await api('POST', 'invite/passkey', {
			token,
			name,
		});
		if (!options.ok) return refused(options);
		const key = await createPasskey(options.data);
		if (!key.ok) return key.message;
		const accepted = await api('POST', 'invite/passkey/accept', {
			token,
			name,
			passkey: key.answer,
		});
		return accepted.ok ? undefined : refused(accepted);
	}
	function refused(result: { status: number; message: string; errors: FieldError[] }): string {
		if (mode === 'invite' && result.status === 404) invitation = 'unusable';
		showErrors(result.errors);
		return result.errors.length > 0 ? '' : result.message;
	}

	async function createAccount(): Promise<string | undefined> {
		const result =
			mode === 'invite'
				? await api('POST', 'invite/accept', { token, name, password })
				: await api('POST', 'setup', { code, name, email, password });
		return result.ok ? undefined : refused(result);
	}

	async function signIn(): Promise<string | undefined> {
		const result = await api('POST', 'auth/sign-in/email', {
			email,
			password,
		});
		if (result.ok) {
			if (result.data.twoFactorRedirect) step = 'code';
			return undefined;
		}
		const code = (result.details as { code?: string } | undefined)?.code;
		if (code === 'ACCOUNT_DISABLED') return result.message;
		if (result.status === 429) return 'Too many attempts. Wait a minute and try again.';
		if (result.status === 0 || result.status >= 500) return result.message;
		// The same answer for an unknown email and a wrong password.
		return 'Email or password is incorrect.';
	}

	function showErrors(list: FieldError[]) {
		errors = list;
		const first = list[0]?.handle;
		if (first) form.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
	}
</script>

<!-- Another link pasted into the same tab changes only the part after `#`. -->
<svelte:window onhashchange={() => mode === 'invite' && location.reload()} />

{#snippet emailField()}
	<Field id="email" label="Email" error={errorOf('email')}>
		{#snippet children(control)}
			<Input
				{...control}
				name="email"
				type="email"
				bind:value={email}
				autocomplete="username"
				readonly={mode === 'invite'}
				class={mode === 'invite' ? 'bg-muted' : ''}
				required
			/>
		{/snippet}
	</Field>
{/snippet}

{#snippet or()}
	<div
		class="flex items-center gap-4 font-mono text-xs text-muted-foreground uppercase before:h-px before:grow before:bg-border after:h-px after:grow after:bg-border"
	>
		or
	</div>
{/snippet}

{#if step === 'passkey'}
	<PasskeyStep onsignedin={enter} onback={() => backToForm()} />
{:else if step === 'code'}
	<SecondStep onsignedin={enter} onrestart={backToForm} />
{:else}
	<AuthFrame
		step={text.step}
		section={text.section}
		label={text.label}
		heading={text.heading}
		decoratedRight={setup}
	>
		{#if mode === 'invite' && invitation !== 'open'}
			<Card padding={6} class="relative flex flex-col gap-6 sm:p-10">
				<Corners />
				{#if invitation === 'checking'}
					<p class="text-muted-foreground" role="status">Checking the link…</p>
				{:else if invitation === 'failed'}
					<Alert>{message}</Alert>
					<Button size="lg" onclick={checkInvitation}>Try again</Button>
				{:else}
					<div role="alert">
						<h2 class="text-base font-medium">This link does not work</h2>
						<p class="text-muted-foreground">
							It may have been used, replaced or revoked, or it is older than 7 days. Ask the person
							who invited you for a new one.
						</p>
					</div>
					<Button size="lg" variant="outline" href="/admin/login">Go to sign in</Button>
				{/if}
			</Card>
		{:else}
			<Card padding={0} class="relative">
				<Corners />
				<form
					bind:this={form}
					onsubmit={submit}
					novalidate={setup}
					class="flex flex-col gap-6 p-6 sm:p-10"
				>
					<div>
						<h2 class="text-base font-medium">{text.title}</h2>
						<p class="text-muted-foreground">{text.note}</p>
					</div>
					{#if message}<Alert>{message}</Alert>{/if}
					{#if mode === 'login' && supportsPasskeys()}
						<Button variant="outline" size="lg" onclick={() => (step = 'passkey')}>
							<KeyRound aria-hidden="true" />
							Sign in with passkey
						</Button>
						{@render or()}
					{/if}
					{#if mode === 'setup'}
						<Field
							id="code"
							label="Setup code"
							hint="The server prints it to its output when it starts."
							error={errorOf('code')}
						>
							{#snippet children(control)}
								<Input
									{...control}
									name="code"
									bind:value={code}
									autocomplete="off"
									spellcheck={false}
									required
								/>
							{/snippet}
						</Field>
					{/if}
					{#if mode === 'invite'}{@render emailField()}{/if}
					{#if setup}
						<Field id="name" label="Name" error={errorOf('name')}>
							{#snippet children(control)}
								<Input {...control} name="name" bind:value={name} autocomplete="name" required />
							{/snippet}
						</Field>
					{/if}
					{#if mode !== 'invite'}{@render emailField()}{/if}
					<Field
						id="password"
						label="Password"
						hint={setup ? 'At least 12 characters.' : undefined}
						error={errorOf('password')}
					>
						{#snippet children(control)}
							<Input
								{...control}
								name="password"
								type="password"
								bind:value={password}
								autocomplete={setup ? 'new-password' : 'current-password'}
								required
							/>
						{/snippet}
					</Field>
					{#if setup}
						<Field id="confirmation" label="Confirm password" error={errorOf('confirmation')}>
							{#snippet children(control)}
								<Input
									{...control}
									name="confirmation"
									type="password"
									bind:value={confirmation}
									autocomplete="new-password"
									required
								/>
							{/snippet}
						</Field>
					{/if}
					{#if mode === 'login'}
						<a class="-mt-3 self-start underline" href="/admin/forgot-password">Forgot password?</a>
					{/if}
					<Button type="submit" size="lg" disabled={busy}>
						{text.submit}
						<ArrowRight aria-hidden="true" />
					</Button>
					{#if mode === 'invite' && supportsPasskeys()}
						{@render or()}
						<Button variant="outline" size="lg" disabled={busy} onclick={acceptWithPasskey}>
							<KeyRound aria-hidden="true" />
							Use a passkey instead of a password
						</Button>
					{/if}
				</form>
				{#if sso && mode !== 'setup'}
					<div class="flex justify-center border-t bg-secondary p-6">
						<Button variant="ghost" href="/admin/sso?next={encodeURIComponent(returnTo)}">
							<Building2 aria-hidden="true" />
							Continue with {sso.name}
						</Button>
					</div>
				{/if}
			</Card>
		{/if}
	</AuthFrame>
{/if}
