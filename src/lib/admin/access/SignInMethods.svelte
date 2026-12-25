<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { Passkey } from '../../server/access/sign-in-methods-types.ts';
	import type { ProfileView } from '../../server/access/users-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { formatAgo } from '../format.ts';
	import { createPasskey, supportsPasskeys } from './passkeys.ts';
	import RecoveryCodes from './RecoveryCodes.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import ChangePassword from './ChangePassword.svelte';
	import ConfirmIdentity from './ConfirmIdentity.svelte';

	let result = $state.raw<ApiResult<ProfileView>>();
	const methods = $derived(result?.ok ? result.data.signIn : undefined);
	/** Without a password or a passkey nothing here can confirm who it is, so nothing is offered. */
	const managed = $derived(!!methods && !methods.password && methods.passkeys.length === 0);
	let changing = $state(false);
	let codes = $state.raw<string[]>();
	type Task =
		| { kind: 'add' }
		| { kind: 'remove'; passkey: Passkey }
		| { kind: 'codes' }
		| { kind: 'disable' };
	let task = $state.raw<Task>();
	const texts = $derived(
		task?.kind === 'remove'
			? {
					title: `Remove ${task.passkey.name}?`,
					description: 'It will no longer sign you in. Delete it on the device too.',
					action: 'Remove passkey',
				}
			: task?.kind === 'codes'
				? {
						title: 'New recovery codes',
						description: 'Your old codes stop working.',
						action: 'Create new codes',
					}
				: task?.kind === 'disable'
					? {
							title: 'Turn off two-factor?',
							description: 'Your password alone will be enough to sign in.',
							action: 'Turn off',
						}
					: {
							title: 'Add a passkey',
							description: 'Confirm that it is you. Then your browser creates the passkey.',
							action: 'Continue',
						},
	);

	async function load() {
		const next = await api('GET', 'profile');
		if (next.ok || !result?.ok) result = next;
		else toast.error('Unable to refresh this page', { description: next.message });
	}
	function retry() {
		result = undefined;
		void load();
	}
	void load();

	async function run(password: string): Promise<string | undefined> {
		if (!task) return undefined;
		const failure = await perform(task, password);
		if (failure === undefined) void load();
		return failure;
	}
	async function perform(current: Task, password: string): Promise<string | undefined> {
		if (current.kind === 'add') {
			const options = await api('GET', 'auth/passkey/generate-register-options');
			if (!options.ok) return options.message;
			const key = await createPasskey(options.data);
			if (!key.ok) return key.message;
			const added = await api('POST', 'auth/passkey/verify-registration', { response: key.answer });
			if (!added.ok) return 'The passkey was not accepted. Try again.';
			toast.success('Passkey added');
			return undefined;
		}
		if (current.kind === 'remove') {
			const removed = await api('DELETE', `profile/passkeys/${current.passkey.id}`);
			// Somebody else, or another tab, was faster.
			if (!removed.ok && removed.status !== 404) return removed.message;
			toast.success('Passkey removed');
			return undefined;
		}
		if (current.kind === 'codes') {
			const made = await api('POST', 'auth/two-factor/generate-backup-codes', { password });
			if (!made.ok) return made.message;
			codes = made.data.backupCodes;
			return undefined;
		}
		const off = await api('POST', 'auth/two-factor/disable', { password });
		if (!off.ok) return off.message;
		toast.success('Two-factor is off');
		return undefined;
	}

	const headClass = 'flex flex-wrap items-start justify-between gap-4';
	const headingClass = 'font-display text-2xl font-semibold';
</script>

<PageHeader title="Sign-in methods" context="My profile" back="/admin/profile" />

{#if !result}
	<Card padding={6} aria-busy="true"><Skeleton class="w-60" /></Card>
{:else if !result.ok || !methods}
	<Card padding={0}>
		<TableState
			title="Unable to load your sign-in methods"
			message={result.ok ? '' : result.message}
			onretry={retry}
		/>
	</Card>
{:else}
	<div class="flex flex-col gap-5">
		{#if methods.sso || managed}
			<Card as="section" padding={6}>
				<h2 class={headingClass}>Single sign-on</h2>
				<p class="mt-1 text-muted-foreground">
					{managed
						? 'Your organization manages how you sign in.'
						: 'You can also sign in through your organization. It asks for its own second step.'}
				</p>
			</Card>
		{/if}
		{#if !managed}
			<Card as="section" padding={6}>
				<div class={headClass}>
					<div>
						<h2 class={headingClass}>Password</h2>
						<p class="mt-1 text-muted-foreground">
							{methods.password
								? 'Changing it signs out your other devices.'
								: 'You sign in with a passkey. A password also works when the passkey is lost.'}
						</p>
					</div>
					<Button variant="outline" onclick={() => (changing = true)}>
						{methods.password ? 'Change password' : 'Set password'}
					</Button>
				</div>
			</Card>

			<Card as="section" padding={6}>
				<div class={headClass}>
					<div>
						<h2 class={headingClass}>Passkeys</h2>
						<p class="mt-1 text-muted-foreground">
							{supportsPasskeys()
								? 'Sign in with your fingerprint, face, screen lock or a security key.'
								: 'This browser or address does not support passkeys. They need HTTPS.'}
						</p>
					</div>
					{#if supportsPasskeys()}
						<Button variant="outline" onclick={() => (task = { kind: 'add' })}>Add passkey</Button>
					{/if}
				</div>
				{#if methods.passkeys.length > 0}
					<ul class="mt-4 border" aria-label="Passkeys">
						{#each methods.passkeys as passkey (passkey.id)}
							<li
								class="flex items-center justify-between gap-4 border-b px-3 py-2 last:border-b-0"
							>
								<div class="min-w-0">
									<p class="truncate font-medium">{passkey.name}</p>
									{#if passkey.created}
										<Caption>
											Added {formatAgo(passkey.created)}
										</Caption>
									{/if}
								</div>
								<!-- The only way in cannot be removed. -->
								{#if methods.password || methods.passkeys.length > 1}
									<Button
										variant="outline"
										size="sm"
										aria-label="Remove {passkey.name}"
										onclick={() => (task = { kind: 'remove', passkey })}
									>
										Remove
									</Button>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</Card>

			<Card as="section" padding={6}>
				<div class={headClass}>
					<div>
						<h2 class={['flex items-center gap-3', headingClass]}>
							Two-factor
							{#if methods.twoFactor}
								<Badge class="border-transparent bg-secondary font-sans">On</Badge>
							{/if}
						</h2>
						<p class="mt-1 text-muted-foreground">
							{methods.password
								? 'After your password we ask for a code from your phone. A passkey needs no code.'
								: 'It protects a password, and your account has none.'}
						</p>
					</div>
					{#if methods.twoFactor}
						<div class="flex flex-wrap gap-2">
							<Button variant="outline" onclick={() => (task = { kind: 'codes' })}>
								New recovery codes
							</Button>
							<Button variant="outline" onclick={() => (task = { kind: 'disable' })}>
								Turn off
							</Button>
						</div>
					{:else if methods.password}
						<Button variant="outline" href="/admin/profile/two-factor">Set up</Button>
					{/if}
				</div>
			</Card>
		{/if}
	</div>

	{#if task}
		<ConfirmIdentity
			bind:open={() => task !== undefined, (open) => !open && (task = undefined)}
			{...texts}
			destructive={task.kind === 'remove' || task.kind === 'disable'}
			hasPassword={methods.password}
			onconfirmed={run}
		/>
	{/if}
	{#if changing}
		<ChangePassword bind:open={changing} first={!methods.password} onsaved={load} />
	{/if}
	{#if codes}
		<Dialog
			bind:open={() => codes !== undefined, (open) => !open && (codes = undefined)}
			title="Save your recovery codes"
			description="Each code works once. You’ll see them only now."
		>
			<RecoveryCodes codes={codes ?? []} />
			{#snippet footer()}
				<Button onclick={() => (codes = undefined)}>I’ve saved them</Button>
			{/snippet}
		</Dialog>
	{/if}
{/if}
