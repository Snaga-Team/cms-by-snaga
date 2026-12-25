<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { RawFieldset } from '../../blueprint-draft.ts';
	import type { BlueprintView } from '../../server/blueprints/blueprint-types.ts';
	import { api, type FieldError } from '../api.ts';
	import { handleFrom } from '../handle-from.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import { initially } from '../initially.ts';

	/** Empty, a copy or from fields of a blueprint. The parent makes a new one for every opening. */
	interface Props {
		open: boolean;
		title?: string;
		note?: string | undefined;
		/** Handle of the fieldset to copy. */
		source?: string | undefined;
		content?: Pick<RawFieldset, 'fields' | 'sections'> | undefined;
		oncreated: (made: RawFieldset) => void;
	}
	let { open = $bindable(), title: start = '', note, source, content, oncreated }: Props = $props();

	let title = $state(initially(() => start));
	let ownHandle = $state<string>();
	let busy = $state(false);
	let message = $state('');
	let errors = $state.raw<FieldError[]>([]);
	let made = false;
	const handle = $derived(ownHandle ?? handleFrom(title));
	const errorOf = (name: string) => errors.find((error) => error.handle === name)?.message;
	/** About the fields that become shared. */
	const others = $derived(errors.filter((error) => !['title', 'handle'].includes(error.handle)));

	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = [];
		const result = await api('POST', 'blueprints/fieldsets', {
			title,
			handle,
			...(source !== undefined && { source }),
			...content,
		});
		busy = false;
		if (!result.ok) {
			errors = result.errors;
			message = result.errors.length > 0 ? '' : result.message;
			const first = result.errors[0]?.handle;
			if (first) document.getElementById(`fieldset-${first}`)?.focus();
			return;
		}
		toast.success(`${title.trim()} created`, {
			description: content && 'Save the blueprint to use it there.',
		});
		const { owner, draft } = result.data;
		made = true;
		oncreated({
			handle: owner,
			title: draft.title,
			fields: draft.fields,
			...(content?.sections && { sections: content.sections }),
		});
		open = false;
	}
</script>

<Dialog
	bind:open
	title={source === undefined ? 'New fieldset' : 'Duplicate fieldset'}
	onCloseAutoFocus={(event) => made && content && event.preventDefault()}
>
	<form id="fieldset-form" class="flex flex-col gap-6" onsubmit={create} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		{#if others.length > 0}
			<Alert title="These fields cannot be shared yet">
				<ul class="list-disc pl-4">
					{#each others as { handle, message } (handle)}
						<li><span class="font-mono text-xs">{handle}</span>: {message}</li>
					{/each}
				</ul>
			</Alert>
		{/if}
		<Field id="fieldset-title" label="Title" error={errorOf('title')}>
			{#snippet children(control)}
				<Input {...control} bind:value={title} data-autofocus required autocomplete="off" />
			{/snippet}
		</Field>
		<Field id="fieldset-handle" label="Handle" error={errorOf('handle')}>
			{#snippet children(control)}
				<Input
					{...control}
					class="font-mono"
					value={handle}
					oninput={(event) => (ownHandle = event.currentTarget.value || undefined)}
					required
					autocomplete="off"
					spellcheck={false}
				/>
			{/snippet}
		</Field>
		{#if note}<p class="border p-3">{note}</p>{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="fieldset-form" disabled={busy}>Create fieldset</Button>
	{/snippet}
</Dialog>
