<script lang="ts">
	import { api } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	interface Props {
		open: boolean;
		container: string;
		/** Folder that gets the new one. Empty for the top. */
		parent: string;
		/** Such as `Images / Press`. */
		place: string;
		oncreated: (folder: string) => void;
	}
	let { open = $bindable(), container, parent, place, oncreated }: Props = $props();

	let name = $state('');
	let busy = $state(false);
	let error = $state('');
	let message = $state('');

	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		const result = await api('POST', `assets/${container}/folders`, {
			parent,
			name,
		});
		busy = false;
		if (!result.ok) {
			error = result.errors[0]?.message ?? '';
			message = error ? '' : result.message;
			if (error) document.getElementById('new-folder-name')?.focus();
			return;
		}
		open = false;
		oncreated(result.data.folder);
	}
</script>

<Dialog bind:open title="New folder" description={place}>
	<form id="new-folder" class="flex flex-col gap-6" onsubmit={create} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="new-folder-name" label="Folder name" {error}>
			{#snippet children(control)}
				<Input {...control} bind:value={name} data-autofocus required autocomplete="off" />
			{/snippet}
		</Field>
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="new-folder" disabled={busy}>Create folder</Button>
	{/snippet}
</Dialog>
