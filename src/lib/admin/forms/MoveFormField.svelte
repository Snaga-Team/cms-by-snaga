<script lang="ts">
	import { labelOf } from '../../blueprint-draft.ts';
	import type { FormBuilder } from './form-builder.svelte.ts';
	import { moveField } from './form-edit.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import { initially } from '../initially.ts';

	/** The way to another place without a mouse. The parent makes a new dialog for every opening. */
	let {
		open = $bindable(),
		builder,
		id,
	}: { open: boolean; builder: FormBuilder; id: string } = $props();
	const { fields } = initially(() => builder);
	const index = fields.findIndex((field) => field.id === id);
	let before = $state(fields[index + 1]?.id ?? '');
	const places = [
		...fields
			.filter((field) => field.id !== id)
			.map((field) => ({ value: field.id, label: `Before ${labelOf(field)}` })),
		{ value: '', label: 'At the end' },
	];
	function move() {
		builder.fields = moveField(builder.fields, id, before || undefined);
		open = false;
	}
</script>

<Dialog bind:open title="Move {builder.nameOf(id)}" class="max-w-96">
	<Field id="move-place" label="Place">
		{#snippet children(control)}
			<Select {...control} bind:value={before} options={places} placeholder="At the end" />
		{/snippet}
	</Field>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button onclick={move}>Move field</Button>
	{/snippet}
</Dialog>
