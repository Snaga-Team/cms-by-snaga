<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import { initially } from '../initially.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Select from '../ui/Select.svelte';
	import { labelOf, newFields, taxonomyHandle, type Wanted } from './missing-fields.ts';
	import { fieldOf, type Choice, type TypeChoice } from './wordpress-choice.svelte.ts';

	/**
	 * Adds fields to the blueprint of a collection that is there, so that more of the old site can
	 * move. It is written at once, like a change in Blueprints. The parent makes a new one for every
	 * opening.
	 */
	interface Props {
		open: boolean;
		choice: Choice;
		type: TypeChoice;
		/** Id of the only source. Otherwise all that are shown and have no field. */
		only?: string | undefined;
	}
	let { open = $bindable(), choice, type, only }: Props = $props();

	const sources = initially(() => {
		const shown = new Set(type.shown.map(({ id }) => id));
		return type.lacking.filter(({ id }) => (only === undefined ? shown.has(id) : id === only));
	});
	let rows = $state(
		sources.map((source) => ({ source, isChosen: true, option: type.proposalOf(source) })),
	);
	const chosen = $derived(rows.filter(({ isChosen }) => isChosen));
	let busy = $state(false);
	let message = $state('');

	async function create() {
		if (busy || chosen.length === 0) return;
		busy = true;
		message = (await write()) ?? '';
		busy = false;
		if (!message) open = false;
	}

	/** What went wrong. Undefined when the fields are there. */
	async function write(): Promise<string | undefined> {
		const wanted: Wanted[] = [];
		for (const row of chosen) {
			let field = fieldOf(row.option);
			if (field.type === 'taxonomy' && !field.taxonomy) {
				const title = labelOf(row.source).slice(0, 100);
				const handle = taxonomyHandle(
					title,
					choice.taxonomies.map((one) => one.handle),
				);
				const made = await api('POST', 'taxonomies', { title, handle, route: '' });
				if (!made.ok) return made.errors[0]?.message ?? made.message;
				changes.taxonomies++;
				choice.addTaxonomy({ handle, title });
				field = { type: 'taxonomy', taxonomy: handle };
				// The next try takes the one that is there now.
				row.option = `taxonomy:${handle}`;
			}
			wanted.push({ source: row.source, field });
		}
		const { collection } = type;
		const view = await api('GET', `blueprints/collections/${collection}`);
		if (!view.ok) return view.message;
		const { draft, seen, reserved, unused } = view.data;
		const { fields, handles } = newFields(wanted, {
			there: draft.fields.map(({ handle }) => handle),
			// Old values in the content would suddenly show up in a new field.
			reserved: [...reserved, ...unused.map(({ path }) => path)],
		});
		const saved = await api('PUT', `blueprints/collections/${collection}`, {
			draft: { ...draft, fields: [...draft.fields, ...fields] },
			seen,
			moves: [],
		});
		if (!saved.ok) return saved.errors[0]?.message ?? saved.message;
		choice.addFields(
			collection,
			wanted.map(({ source, field }) => ({
				handle: handles[source.id]!,
				label: labelOf(source),
				type: field.type,
				required: false,
			})),
		);
		for (const [source, handle] of Object.entries(handles)) type.put(source, handle);
		toast.success(`${count(fields.length, 'field')} added to ${type.goesTo}`);
		return undefined;
	}
</script>

<Dialog
	bind:open
	title={only === undefined ? 'Create missing fields' : 'Create a field'}
	description="This changes the blueprint of {type.goesTo} now, before the import. Entries that are already there stay as they are. Undoing the import does not undo this."
	class="max-w-140"
>
	<div class="flex flex-col gap-4">
		{#if message}<Alert title="The fields were not created"><p>{message}</p></Alert>{/if}
		<ul class="flex flex-col gap-3">
			{#each rows as row (row.source.id)}
				<li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					{#if only === undefined}
						<CheckboxRow bind:checked={row.isChosen} disabled={busy} class="min-w-0 flex-1">
							<span class="min-w-0 break-words">{labelOf(row.source)}</span>
						</CheckboxRow>
					{:else}
						<span class="min-w-0 flex-1 break-words">{labelOf(row.source)}</span>
					{/if}
					<Select
						class="w-60!"
						aria-label="Type of {labelOf(row.source)}"
						bind:value={row.option}
						options={type.newOptionsOf(row.source)}
						disabled={busy || !row.isChosen}
					/>
				</li>
			{/each}
		</ul>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button disabled={busy || chosen.length === 0} onclick={create}>
			{only === undefined ? `Create ${count(chosen.length, 'field')}` : 'Create field'}
		</Button>
	{/snippet}
</Dialog>
