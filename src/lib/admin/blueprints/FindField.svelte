<script lang="ts">
	import { labelOf, type RawField, type RawTab } from '../../blueprint-draft.ts';
	import { sectionOf } from '../../field-types.ts';
	import type { Card } from './blueprint-edit.ts';
	import type { Builder } from './builder.svelte.ts';
	import { iconOf } from './field-icons.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Input from '../ui/Input.svelte';

	let { open = $bindable(), builder }: { open: boolean; builder: Builder } = $props();
	let search = $state('');

	interface Found {
		field: RawField;
		/** Handles from the blueprint. */
		path: string[];
		place: string;
	}
	/** Fields of a fieldset are found in the fieldset. */
	const listOf = (fields: RawField[], path: string[], places: string[], tabs: RawTab[]): Found[] =>
		fields.flatMap((field) => {
			const section = tabs.length > 0 ? sectionOf(tabs, field) : undefined;
			const tab = tabs.find(({ sections }) => sections.some(({ handle }) => handle === section));
			const label = tab?.sections.find(({ handle }) => handle === section)?.label;
			const here = [...path, field.handle];
			const place = [...places, tab?.label, label].filter((one) => one !== undefined);
			return [
				{ field, path: here, place: place.join(' / ') },
				...listOf(field.fields ?? [], here, [...places, labelOf(field)], []),
			];
		});
	const all = $derived(listOf(builder.draft.fields, [], [], builder.draft.tabs ?? []));
	const found = $derived(
		all.filter(({ field }) =>
			`${labelOf(field)} ${field.handle}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	let chosen: Card | undefined;
	function pick({ path }: Found) {
		chosen = builder.find(path);
		open = false;
	}
</script>

<Dialog
	bind:open
	title="Find field"
	onCloseAutoFocus={(event) => {
		if (!chosen) return;
		event.preventDefault();
		void builder.focusCard(chosen.key);
	}}
>
	<Input
		type="search"
		aria-label="Label or handle"
		placeholder="Label or handle…"
		bind:value={search}
		data-autofocus
		autocomplete="off"
		onkeydown={(event) => {
			if (event.key !== 'Enter' || !found[0]) return;
			event.preventDefault();
			pick(found[0]);
		}}
	/>
	<ul class="mt-3 flex max-h-80 flex-col overflow-y-auto" aria-label="Fields">
		{#each found as one, index (index)}
			{const Icon = $derived(iconOf(one.field.type))}
			<li>
				<button
					type="button"
					class="flex min-h-10 w-full cursor-pointer items-center gap-3 px-2 text-left hover:bg-accent focus-visible:-outline-offset-3"
					onclick={() => pick(one)}
				>
					<Icon class="size-4 shrink-0" aria-hidden="true" />
					<span class="min-w-0 flex-1 truncate">
						{labelOf(one.field)}
						<Caption verbatim as="span" class="ml-2">{one.field.handle}</Caption>
					</span>
					<span class="text-xs text-muted-foreground">{one.place}</span>
				</button>
			</li>
		{/each}
	</ul>
	{#if found.length === 0}
		<p class="py-3 text-muted-foreground" role="status">No fields match.</p>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
	{/snippet}
</Dialog>
