<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import type { ApiResult, FieldError } from '../api.ts';
	import { handleFrom } from '../handle-from.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import Dialog from './Dialog.svelte';
	import Field from './Field.svelte';
	import Input from './Input.svelte';
	import { initially } from '../initially.ts';

	/**
	 * A title, the handle made from it, and a button that creates. The parent makes a new dialog for
	 * every opening.
	 */
	interface Props {
		open: boolean;
		title: string;
		description?: string | undefined;
		class?: string;
		/** Starts the ids of the form and of its fields: a field of the server is `{id}-{name}`. */
		id: string;
		/** Words on the button. */
		submit: string;
		/** The title to start with. */
		initial?: string;
		/** Less room between the fields. */
		tight?: boolean;
		create: (values: { title: string; handle: string }) => Promise<ApiResult<T>>;
		oncreated: (data: T, values: { title: string; handle: string }) => unknown;
		/** Fields after the handle. */
		children?: Snippet<[{ handle: string; errorOf: (name: string) => string | undefined }]>;
		/** Stands instead of the form once there is nothing more to fill in. */
		done?: Snippet | undefined;
		doneFooter?: Snippet;
	}

	let {
		open = $bindable(),
		title,
		description,
		class: className,
		id,
		submit,
		initial = '',
		tight = false,
		create,
		oncreated,
		children,
		done,
		doneFooter,
	}: Props = $props();

	let name = $state(initially(() => initial));
	let ownHandle = $state<string>();
	let busy = $state(false);
	let message = $state('');
	let errors = $state.raw<FieldError[]>([]);
	const handle = $derived(ownHandle ?? handleFrom(name));
	const errorOf = (field: string) => errors.find((error) => error.handle === field)?.message;

	async function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = [];
		const values = { title: name, handle };
		const result = await create(values);
		busy = false;
		if (!result.ok) {
			errors = result.errors;
			message = result.errors.length > 0 ? '' : result.message;
			const first = result.errors[0]?.handle;
			if (first) document.getElementById(`${id}-${first}`)?.focus();
			return;
		}
		await oncreated(result.data, values);
	}
</script>

<Dialog
	bind:open
	{title}
	{...description ? { description } : {}}
	{...className ? { class: className } : {}}
>
	{#if done}
		{@render done()}
	{:else}
		<form id="{id}-form" class={['flex flex-col', tight ? 'gap-4' : 'gap-6']} {onsubmit} novalidate>
			{#if message}<Alert>{message}</Alert>{/if}
			<Field id="{id}-title" label="Title" error={errorOf('title')}>
				{#snippet children(control)}
					<Input {...control} bind:value={name} data-autofocus required autocomplete="off" />
				{/snippet}
			</Field>
			<Field id="{id}-handle" label="Handle" error={errorOf('handle')}>
				{#snippet children(control)}
					<Input
						{...control}
						value={handle}
						oninput={(event) => (ownHandle = event.currentTarget.value || undefined)}
						required
						autocomplete="off"
						spellcheck={false}
					/>
				{/snippet}
			</Field>
			{@render children?.({ handle, errorOf })}
		</form>
	{/if}
	{#snippet footer()}
		{#if done}
			{@render doneFooter?.()}
		{:else}
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button type="submit" form="{id}-form" disabled={busy}>{submit}</Button>
		{/if}
	{/snippet}
</Dialog>
