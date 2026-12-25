<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type { ProfileView } from '../../server/access/users-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { siteNames } from './roles.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	let result = $state.raw<ApiResult<ProfileView>>();
	let stored = $state('');
	let name = $state('');
	let saving = $state(false);
	let message = $state('');
	let error = $state('');
	const dirty = $derived(name.trim() !== stored);

	async function load() {
		result = undefined;
		const next = await api('GET', 'profile');
		if (next.ok) stored = name = next.data.name;
		result = next;
	}
	void load();

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (saving || !dirty) return;
		saving = true;
		message = error = '';
		const saved = await api('PUT', 'profile', { name });
		saving = false;
		if (!saved.ok) {
			error = saved.errors[0]?.message ?? '';
			message = error ? '' : saved.message;
			if (error) document.getElementById('profile-name')?.focus();
			return;
		}
		stored = name = saved.data.name;
		toast.success('Profile saved');
		// The name is also in the header.
		await invalidateAll();
	}
	function discard() {
		name = stored;
		message = error = '';
	}

	const methodsOf = ({ password, sso, twoFactor, passkeys }: ProfileView['signIn']) =>
		[
			password && (twoFactor ? 'Password with two-factor' : 'Password'),
			passkeys[0] && 'Passkey',
			sso && 'Single sign-on',
		]
			.filter(Boolean)
			.join(', ');
	const headingClass = 'font-display text-2xl font-semibold';
	const valueClass = 'mt-1.5 text-base font-medium wrap-anywhere';
</script>

<PageHeader title="My profile" context="My account">
	{#if result?.ok}
		<p class="self-center text-xs text-muted-foreground" role="status">
			{saving ? 'Saving…' : dirty ? 'Unsaved changes' : ''}
		</p>
		<Button variant="outline" onclick={discard} disabled={!dirty || saving}>Discard</Button>
		<Button type="submit" form="profile-form" disabled={!dirty || saving}>Save changes</Button>
	{/if}
</PageHeader>

{#if !result}
	<Card padding={6} aria-busy="true"><Skeleton class="w-60" /></Card>
{:else if !result.ok}
	<Card padding={0}>
		<TableState title="Unable to load your profile" message={result.message} onretry={load} />
	</Card>
{:else}
	{#if message}
		<div class="mb-5"><Alert title="Your changes are not saved">{message}</Alert></div>
	{/if}
	<div class="flex flex-col gap-5">
		<Card as="section" padding={6}>
			<h2 class={headingClass}>Personal details</h2>
			<form id="profile-form" class="mt-4 grid gap-4 md:grid-cols-2" onsubmit={save} novalidate>
				<Field id="profile-name" label="Display name" {error}>
					{#snippet children(control)}
						<Input {...control} bind:value={name} required autocomplete="name" />
					{/snippet}
				</Field>
				<dl>
					<dt class="text-muted-foreground">Sign-in email</dt>
					<dd class={valueClass}>{result.data.email}</dd>
				</dl>
			</form>
			<div class="mt-4 flex flex-wrap items-center justify-between gap-4 border-t pt-4">
				<dl>
					<dt class="text-muted-foreground">Sign-in methods</dt>
					<dd class={valueClass}>{methodsOf(result.data.signIn)}</dd>
				</dl>
				<Button variant="outline" href="/admin/profile/sign-in">Manage sign-in methods</Button>
			</div>
		</Card>
		<Card as="section" padding={6}>
			<div class="flex items-center justify-between gap-4">
				<h2 class={headingClass}>Project access</h2>
				<Badge class="border-transparent bg-secondary">Read only</Badge>
			</div>
			<dl class="mt-4 grid gap-4 md:grid-cols-3">
				<div>
					<dt class="text-muted-foreground">Role</dt>
					<dd class={valueClass}>{result.data.roles.join(', ') || 'No role'}</dd>
				</div>
				<div>
					<dt class="text-muted-foreground">Groups</dt>
					<dd class={valueClass}>{result.data.groups.join(', ') || 'None'}</dd>
				</div>
				<div>
					<dt class="text-muted-foreground">Sites</dt>
					<dd class={valueClass}>{siteNames(result.data.allowedSites, result.data.sites)}</dd>
				</div>
			</dl>
			<p class="mt-4 text-muted-foreground">Contact an administrator to change your access.</p>
		</Card>
	</div>
{/if}

<LeaveGuard {dirty} thing="profile" />
