<script lang="ts">
	import { handleFrom } from '../handle-from.ts';
	import { labelOfProperty, type StyleProperty } from '../../style-properties.ts';
	import { stylesOf, type PartStyles, type StyleEntry, type StyleValue } from '../../styles.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Switch from '../ui/Switch.svelte';

	/** Makes a class of what the element has of its own. The look of the element stays. */
	interface Props {
		shared: SharedStyles;
		/** Name of the element. */
		label: string;
		/** Name of the class, when the person has typed it before. */
		name: string;
		/** Its own values in one part. */
		entries: StyleEntry[];
		show: (value: StyleValue) => string;
		/** The class is there. `moved`: what the element no longer needs. Undefined: it is not applied. */
		oncreate: (handle: string, moved: StyleEntry[] | undefined) => void;
		onclose: () => void;
	}
	let { shared, label, name, entries, show, oncreate, onclose }: Props = $props();

	/** A property goes as a whole: with all its widths and states. */
	const rows = $derived(
		[...Map.groupBy(entries, ({ property }) => property)].map(([property, list]) => ({
			property,
			label: labelOfProperty(property),
			values: [...new Set(list.map(({ value }) => show(value)))].join(' / '),
			// A picture belongs to its page, and the library counts it there.
			mayMove: list.every(({ value }) => typeof value === 'string'),
		})),
	);
	// The dialog is made anew for each name.
	// svelte-ignore state_referenced_locally
	let title = $state(name);
	let skipped = $state.raw<ReadonlySet<StyleProperty>>(new Set());
	let applies = $state(true);
	let busy = $state(false);
	let failure = $state('');
	const chosen = $derived(
		rows.filter(({ property, mayMove }) => mayMove && !skipped.has(property)),
	);
	/** A new class can be empty, but not when the person has turned everything off. */
	const mayCreate = $derived(rows.length === 0 || chosen.length > 0);
	const staying = $derived(rows.filter((row) => !chosen.includes(row)));

	async function create(event: Event) {
		event.preventDefault();
		if (busy || !mayCreate) return;
		if (title.trim() === '') {
			failure = 'Give it a name';
			return;
		}
		busy = true;
		failure = '';
		const names = new Set(chosen.map(({ property }) => property));
		const moved = entries.filter(({ property }) => names.has(property));
		const [styles = {}] = Object.values(stylesOf(stylesFrom(moved)));
		const handle = shared.freeHandle('classes', handleFrom(title));
		const result = await shared.create('classes', handle, { title: title.trim(), styles });
		busy = false;
		if (result.ok) oncreate(handle, applies ? moved : undefined);
		else failure = result.errors[0]?.message ?? result.message;
	}
	function stylesFrom(list: StyleEntry[]): Record<string, PartStyles> {
		const styles: PartStyles = {};
		for (const { breakpoint, state, property, value } of list) {
			((styles[breakpoint] ??= {})[state] ??= {})[property] = value;
		}
		return { part: styles };
	}
</script>

<Dialog bind:open={() => true, (open) => !open && !busy && onclose()} title="Create style class">
	<form id="create-class" class="flex flex-col gap-4" onsubmit={create}>
		<Field id="class-title" label="Name" required error={failure}>
			{#snippet children(control)}
				<Input {...control} data-autofocus maxlength={100} autocomplete="off" bind:value={title} />
			{/snippet}
		</Field>
		<ul class="flex flex-col gap-3">
			{#each rows as { property, label, values, mayMove } (property)}
				<li class="flex items-center gap-4">
					<label for="class-{property}" class="min-w-0 flex-1 wrap-anywhere">
						<span class="font-medium">{label}</span>
						<span class="text-muted-foreground"> · {values}</span>
					</label>
					<Switch
						id="class-{property}"
						checked={mayMove && !skipped.has(property)}
						disabled={!mayMove}
						onCheckedChange={(on) => {
							const next = new Set(skipped);
							if (on) next.delete(property);
							else next.add(property);
							skipped = next;
						}}
					/>
				</li>
			{/each}
			<li class="flex items-center gap-4 border-t pt-3">
				<label for="class-applies" class="flex-1 font-medium">Apply to this element</label>
				<Switch id="class-applies" bind:checked={applies} />
			</li>
		</ul>
		<p class="text-muted-foreground">
			{#if applies}
				{#if staying.length > 0}
					{staying.map(({ label }) => label).join(', ')}
					{staying.length === 1 ? 'stays' : 'stay'} local.
				{/if}
				{rows.length === 0
					? 'The class is empty. Choose it above the styles and set its values.'
					: `${label} will keep its current appearance.`}
			{:else}
				{label} stays as it is, with its own values.
			{/if}
		</p>
		{#if applies}
			<Alert variant="info">
				The class starts as a draft. Publish it before the page that has it.
			</Alert>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" disabled={busy} onclick={onclose}>Cancel</Button>
		<Button type="submit" form="create-class" disabled={busy || !mayCreate}>Create class</Button>
	{/snippet}
</Dialog>
