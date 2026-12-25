<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import NewThingDialog from '../ui/NewThingDialog.svelte';
	import { initially } from '../initially.ts';

	/** Cannot be a handle. */
	const BLANK = '@blank';

	/** The parent makes a new dialog for every opening. */
	interface Props {
		open: boolean;
		forms: readonly { handle: string; title: string }[];
		/** Handle of the form to start from. */
		copyOf?: string;
	}
	let { open = $bindable(), forms, copyOf = '' }: Props = $props();

	let source = $state(initially(() => copyOf || BLANK));
	const original = initially(() => forms.find(({ handle }) => handle === copyOf));
	const create = (values: { title: string; handle: string }) =>
		api('POST', 'forms', { ...values, ...(source !== BLANK && { copyOf: source }) });

	async function oncreated(_: unknown, { title, handle }: { title: string; handle: string }) {
		toast.success(`${title.trim()} created`);
		changes.forms++;
		await goto(`/admin/forms/${handle}`);
		open = false;
	}
</script>

<NewThingDialog
	bind:open
	title="New form"
	id="new-form"
	submit="Create form"
	initial={original ? `${original.title} copy` : ''}
	{create}
	{oncreated}
>
	{#snippet children({ errorOf })}
		<Field
			id="new-form-copyOf"
			label="Start from"
			hint={source !== BLANK ? 'Fields and settings are copied. Submissions are not.' : undefined}
			error={errorOf('copyOf')}
		>
			{#snippet children(control)}
				<Select
					{...control}
					bind:value={source}
					options={[
						{ value: BLANK, label: 'Blank form' },
						...forms.map(({ handle, title }) => ({ value: handle, label: title })),
					]}
				/>
			{/snippet}
		</Field>
	{/snippet}
</NewThingDialog>
