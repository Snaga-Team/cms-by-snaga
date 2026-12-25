<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, type FieldError } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		/** The new group starts with its description, but without its members. */
		copyOf?: { name: string; description: string };
	}
	let { open = $bindable(), copyOf }: Props = $props();

	// The parent makes a new dialog for every opening.
	let name = $state(initially(() => (copyOf ? `${copyOf.name} copy` : '')));
	let description = $state(initially(() => copyOf?.description ?? ''));
	let busy = $state(false);
	let message = $state('');
	let errors = $state<FieldError[]>([]);
	const errorOf = (handle: string) => errors.find((error) => error.handle === handle)?.message;

	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = [];
		const result = await api('POST', 'groups', { name, description });
		busy = false;
		if (!result.ok) {
			errors = result.errors;
			message = result.errors.length > 0 ? '' : result.message;
			const first = result.errors[0]?.handle;
			if (first) document.getElementById(`group-form-${first}`)?.focus();
			return;
		}
		await goto(`/admin/roles/groups/${result.data.handle}`);
	}
</script>

<Dialog
	bind:open
	title={copyOf ? 'Duplicate group' : 'New group'}
	description={copyOf
		? `Copy the description without adding ${copyOf.name} members.`
		: 'Add project members after creating the group.'}
>
	<form id="group-form" class="flex flex-col gap-6" onsubmit={create} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="group-form-name" label="Group name" error={errorOf('name')}>
			{#snippet children(control)}
				<Input {...control} bind:value={name} data-autofocus required autocomplete="off" />
			{/snippet}
		</Field>
		<Field id="group-form-description" label="Description" error={errorOf('description')}>
			{#snippet children(control)}
				<Input {...control} bind:value={description} autocomplete="off" />
			{/snippet}
		</Field>
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="group-form" disabled={busy}>Create group</Button>
	{/snippet}
</Dialog>
