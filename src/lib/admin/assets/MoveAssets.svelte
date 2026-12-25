<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		container: { handle: string; title: string };
		folders: string[];
		/** At least one, all from the container. */
		files: AssetRow[];
		onmoved: () => void;
	}
	let { open = $bindable(), container, folders, files, onmoved }: Props = $props();

	// The dialog is made anew each time it opens.
	let folder = $state(initially(() => files[0]?.folder ?? ''));
	let busy = $state(false);
	let message = $state('');

	const what = $derived(files.length === 1 ? files[0]!.name : count(files.length, 'file'));
	const place = $derived([container.title, ...folder.split('/')].filter(Boolean).join(' / '));

	async function move() {
		if (busy) return;
		busy = true;
		const result = await api('POST', `assets/${container.handle}/move`, {
			files: files.map(({ id, folder }) => ({ id, folder })),
			folder,
		});
		busy = false;
		if (!result.ok) {
			message = result.message;
			// The list behind is old.
			changes.assets++;
			return;
		}
		const names = new Map(files.map(({ id, name }) => [id, name]));
		const renamed = result.data.moved.filter(({ id, name }) => names.get(id) !== name);
		const title = `${what} moved to ${place}`;
		// The parent forgets the files with this.
		open = false;
		toast.success(title, {
			description:
				renamed.length > 0
					? `Some names were taken: ${renamed.map(({ name }) => name).join(', ')}.`
					: undefined,
		});
		onmoved();
		changes.assets++;
	}
</script>

<Dialog bind:open title="Move {what}" description="Everything that uses the files keeps working.">
	<div class="flex flex-col gap-4">
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="move-folder" label="Folder">
			{#snippet children(control)}
				<Select
					{...control}
					class="w-full"
					bind:value={folder}
					options={folders.map((path) => ({ value: path, label: path.replaceAll('/', ' / ') }))}
					placeholder={container.title}
					emptyLabel={container.title}
				/>
			{/snippet}
		</Field>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button disabled={busy || files.every((file) => file.folder === folder)} onclick={move}>
			Move {files.length === 1 ? 'file' : 'files'}
		</Button>
	{/snippet}
</Dialog>
