<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, type FieldError } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		/** Roles to copy from. Without them the dialog makes an empty role. */
		sources?: { handle: string; title: string; description: string }[];
		copyOf?: string;
	}
	let { open = $bindable(), sources, copyOf = '' }: Props = $props();

	const nameOfCopy = (handle: string) => {
		const source = sources?.find((role) => role.handle === handle);
		return source ? `${source.title} copy` : '';
	};
	// The parent makes a new dialog for every opening.
	let from = $state(initially(() => copyOf));
	let title = $state(initially(() => nameOfCopy(copyOf)));
	let description = $state('');
	let busy = $state(false);
	let message = $state('');
	let errors = $state<FieldError[]>([]);
	const errorOf = (handle: string) => errors.find((error) => error.handle === handle)?.message;

	function chooseSource(handle: string) {
		if (title === nameOfCopy(from)) title = nameOfCopy(handle);
		from = handle;
	}

	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = [];
		const source = sources?.find((role) => role.handle === from);
		const result = await api('POST', 'roles', {
			title,
			...(source ? { copyOf: from, description: source.description } : { description }),
		});
		busy = false;
		if (!result.ok) {
			errors = result.errors;
			message = result.errors.length > 0 ? '' : result.message;
			if (errorOf('title')) document.getElementById('role-title')?.focus();
			return;
		}
		await goto(`/admin/roles/${result.data.handle}`);
	}
</script>

<Dialog
	bind:open
	title={sources ? 'Duplicate role' : 'New role'}
	description={sources
		? 'Review the copied permissions before assigning users.'
		: 'Assign permissions before adding users.'}
>
	<form id="role-form" class="flex flex-col gap-6" onsubmit={create} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="role-title" label="Role name" error={errorOf('title')}>
			{#snippet children(control)}
				<Input {...control} bind:value={title} data-autofocus required autocomplete="off" />
			{/snippet}
		</Field>
		{#if sources}
			<Field id="role-source" label="Copy permissions from">
				{#snippet children(control)}
					<Select
						{...control}
						value={from}
						options={sources.map(({ handle, title }) => ({ value: handle, label: title }))}
						onchange={chooseSource}
					/>
				{/snippet}
			</Field>
		{:else}
			<Field id="role-description" label="Description" error={errorOf('description')}>
				{#snippet children(control)}
					<Input {...control} bind:value={description} autocomplete="off" />
				{/snippet}
			</Field>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="role-form" disabled={busy}>Create role</Button>
	{/snippet}
</Dialog>
