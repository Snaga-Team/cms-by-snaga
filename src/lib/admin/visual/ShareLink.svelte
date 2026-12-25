<script lang="ts">
	import type { EntryAddress } from '../../api-routes.ts';
	import type { CreatedShare, ShareView } from '../../server/visual/share-types.ts';
	import { api, type FieldError } from '../api.ts';
	import { formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import CopyField from '../ui/CopyField.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import { initially } from '../initially.ts';

	/** Links to the saved draft for people without an account. */
	interface Props {
		open: boolean;
		/** Of the entry. */
		path: EntryAddress;
		locale: string;
		title: string;
		/** The person has edits that the link does not show. */
		dirty: boolean;
	}
	let { open = $bindable(), path, locale, title, dirty }: Props = $props();

	const terms = [
		{ value: '1', label: 'In 1 day' },
		{ value: '7', label: 'In 7 days' },
		{ value: '30', label: 'In 30 days' },
	];
	let days = $state('7');
	let password = $state('');
	let made = $state.raw<string>();
	let links = $state.raw<ShareView[]>([]);
	let busy = $state(false);
	let message = $state('');
	let errors = $state.raw<FieldError[]>([]);
	const passwordError = $derived(errors.find(({ handle }) => handle === 'password')?.message);
	let active = $state<HTMLElement>();

	// The parent makes a new dialog for every opening.
	void api(
		'GET',
		initially(() => `${path}/shares?${new URLSearchParams({ locale })}` as const),
	).then((result) => {
		if (result.ok) links = result.data;
		else message = result.message;
	});

	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = [];
		const result = await api('POST', `${path}/shares`, {
			locale,
			days: Number(days),
			...(password && { password }),
		});
		busy = false;
		if (result.ok) {
			made = result.data.url;
			links = result.data.links;
			return;
		}
		errors = result.errors;
		if (passwordError) document.getElementById('share-password')?.focus();
		else message = result.message;
	}
	async function revoke(id: string) {
		if (busy) return;
		busy = true;
		message = '';
		const result = await api('DELETE', `${path}/shares`, { locale, id });
		busy = false;
		if (!result.ok) {
			message = result.message;
			return;
		}
		links = result.data;
		// The pressed button is gone.
		active?.focus();
	}
</script>

<Dialog
	bind:open
	title={made ? 'Preview link' : 'Share preview'}
	description={made
		? 'The link is shown only now. Copy it before you close this.'
		: `Anyone with the link sees the latest saved draft of ${title}. They cannot edit it.`}
	class="max-w-140"
>
	<div class="flex flex-col gap-6">
		{#if message}<Alert>{message}</Alert>{/if}
		{#if made}
			<CopyField id="share-link" label="Link" value={made} />
		{:else}
			{#if dirty}
				<Alert variant="info">
					Your latest edits are not in the link until you save the draft.
				</Alert>
			{/if}
			<form id="share-form" class="flex flex-col gap-6" onsubmit={create} novalidate>
				<Field id="share-days" label="Link expires">
					{#snippet children(control)}
						<Select {...control} bind:value={days} options={terms} />
					{/snippet}
				</Field>
				<Field
					id="share-password"
					label="Password (optional)"
					hint="At least 8 characters. Send it separately from the link."
					error={passwordError}
				>
					{#snippet children(control)}
						<Input
							{...control}
							type="password"
							bind:value={password}
							maxlength={128}
							autocomplete="new-password"
						/>
					{/snippet}
				</Field>
			</form>
		{/if}
		{#if links.length > 0}
			<section aria-labelledby="share-active">
				<h3
					id="share-active"
					tabindex="-1"
					class="mb-2 font-medium outline-none"
					bind:this={active}
				>
					Active links
				</h3>
				<ul class="border">
					{#each links as { id, creator, created, expires, hasPassword } (id)}
						<li class="flex items-center justify-between gap-4 p-3 not-last:border-b">
							<div class="min-w-0">
								<p class="truncate">Expires {formatDate(expires)}</p>
								<p class="truncate text-muted-foreground">
									{creator}, {formatDate(created)}{hasPassword ? ', with password' : ''}
								</p>
							</div>
							<Button
								variant="outline"
								size="sm"
								disabled={busy}
								aria-label="Revoke the link that expires {formatDate(expires)}"
								onclick={() => revoke(id)}
							>
								Revoke
							</Button>
						</li>
					{/each}
				</ul>
			</section>
		{:else if made}
			<!-- The one on the screen has just been revoked. -->
			<Alert variant="info">The link no longer works.</Alert>
		{/if}
	</div>
	{#snippet footer()}
		{#if made}
			<Button variant="outline" onclick={() => (open = false)}>Done</Button>
		{:else}
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button type="submit" form="share-form" disabled={busy}>Create link</Button>
		{/if}
	{/snippet}
</Dialog>
