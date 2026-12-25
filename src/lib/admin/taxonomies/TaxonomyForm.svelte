<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type { TaxonomyRow } from '../../server/taxonomies/taxonomies-types.ts';
	import { api, type FieldError } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { handleFrom } from '../handle-from.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import PrefixedInput from '../ui/PrefixedInput.svelte';
	import RedirectOption from '../seo/RedirectOption.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		/** Undefined for a new one. */
		taxonomy?: TaxonomyRow;
	}
	let { open = $bindable(), taxonomy }: Props = $props();

	// The parent makes a new dialog for every opening.
	let title = $state(initially(() => taxonomy?.title ?? ''));
	let ownHandle = $state(initially(() => taxonomy?.handle));
	let route = $state(initially(() => taxonomy?.route?.slice(1) ?? ''));
	let redirect = $state(true);
	let busy = $state(false);
	let message = $state('');
	let errors = $state<FieldError[]>([]);

	const handle = $derived(ownHandle ?? handleFrom(title));
	const path = $derived(route.trim().replace(/^\/+/, ''));
	/** Terms on the site get another address. */
	const moves = $derived(
		!!taxonomy?.route && taxonomy.terms > 0 && !!path && `/${path}` !== taxonomy.route,
	);
	const errorOf = (name: string) => errors.find((error) => error.handle === name)?.message;

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = [];
		const body = { title, route: path && `/${path}` };
		const result = taxonomy
			? await api('PUT', `taxonomies/${taxonomy.handle}`, {
					...body,
					seen: taxonomy.seen,
					redirect,
				})
			: await api('POST', 'taxonomies', { ...body, handle });
		busy = false;
		if (!result.ok) {
			errors = result.errors;
			message = result.errors.length > 0 ? '' : result.message;
			const first = result.errors[0]?.handle;
			if (first) document.getElementById(`taxonomy-${first}`)?.focus();
			// The next opening starts with what is there now.
			if (result.status === 409) changes.taxonomies++;
			return;
		}
		toast.success(`${title.trim()} ${taxonomy ? 'saved' : 'created'}`);
		changes.taxonomies++;
		if (!taxonomy) await goto(`/admin/taxonomies/${handle}`);
		// Last: the parent takes the props away with the dialog.
		open = false;
	}
</script>

<Dialog bind:open title={taxonomy ? 'Edit taxonomy' : 'New taxonomy'}>
	<form id="taxonomy-form" class="flex flex-col gap-6" onsubmit={save} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="taxonomy-title" label="Title" error={errorOf('title')}>
			{#snippet children(control)}
				<Input {...control} bind:value={title} data-autofocus required autocomplete="off" />
			{/snippet}
		</Field>
		<Field
			id="taxonomy-handle"
			label="Handle"
			error={errorOf('handle')}
			hint={taxonomy ? 'Entries and blueprints refer to it, so it does not change.' : undefined}
		>
			{#snippet children(control)}
				<Input
					{...control}
					value={handle}
					oninput={(event) => (ownHandle = event.currentTarget.value || undefined)}
					readonly={!!taxonomy}
					required
					autocomplete="off"
					spellcheck={false}
				/>
			{/snippet}
		</Field>
		<Field
			id="taxonomy-route"
			label="Route"
			error={errorOf('route')}
			hint={taxonomy?.route
				? 'A new route changes the address of every term.'
				: 'Empty: terms have no pages.'}
		>
			{#snippet children(control)}
				<PrefixedInput
					{...control}
					prefix="/"
					bind:value={route}
					placeholder="{handle || 'series'}/{'{slug}'}"
				/>
			{/snippet}
		</Field>
		{#if moves}<RedirectOption id="taxonomy-redirect" bind:checked={redirect} />{/if}
		{#if !taxonomy}
			<Field id="taxonomy-blueprint" label="Blueprint" hint="Created with the taxonomy.">
				{#snippet children(control)}
					<PrefixedInput
						{...control}
						prefix="blueprints/taxonomies/"
						value="{handle}.yaml"
						readonly
					/>
				{/snippet}
			</Field>
			<p class="text-muted-foreground">
				Collections appear automatically when their blueprints reference this taxonomy.
			</p>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="taxonomy-form" disabled={busy}>
			{taxonomy ? 'Save taxonomy' : 'Create taxonomy'}
		</Button>
	{/snippet}
</Dialog>
