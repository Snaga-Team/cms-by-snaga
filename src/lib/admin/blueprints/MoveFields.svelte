<script lang="ts">
	import { labelOf } from '../../blueprint-draft.ts';
	import { cardsIn, FLAT, moveFields, sendSection, tabOf } from './blueprint-edit.ts';
	import type { Builder } from './builder.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import { initially } from '../initially.ts';

	/** The way to another tab without a mouse: for fields or for a whole section. */
	interface Props {
		open: boolean;
		builder: Builder;
		/** Keys of the fields, or the handle of a section. */
		what: { keys: string[] } | { section: string };
	}
	let { open = $bindable(), builder, what }: Props = $props();
	// The parent makes a new dialog for every opening.
	const { layout } = initially(() => builder);
	const keys = initially(() => ('keys' in what ? what.keys : []));
	const moved = initially(() => ('section' in what ? what.section : undefined));

	const own = layout.cards.find(({ key }) => key === keys[0])?.field.section ?? FLAT;
	let tab = $state(
		moved === undefined
			? (tabOf(layout, own)?.handle ?? FLAT)
			: (layout.tabs.find((one) => one !== tabOf(layout, moved))?.handle ?? FLAT),
	);
	let section = $state(own);
	let before = $state('');
	const tabs = layout.tabs
		.filter((one) => moved === undefined || one !== tabOf(layout, moved))
		.map(({ handle, label }) => ({ value: handle, label }));
	const sections = $derived(
		(layout.tabs.find(({ handle }) => handle === tab)?.sections ?? []).map(({ handle, label }) => ({
			value: handle,
			label,
		})),
	);
	const places = $derived([
		...cardsIn(layout, section)
			.filter(({ key }) => !keys.includes(key))
			.map(({ key, field }) => ({ value: key, label: `Before ${labelOf(field)}` })),
		{ value: '', label: 'At the end' },
	]);

	function move() {
		if (moved !== undefined) builder.layout = sendSection(layout, moved, tab);
		else builder.layout = moveFields(layout, keys, section, before || undefined);
		builder.tab = tab;
		open = false;
		if (keys[0]) void builder.focusCard(keys[0]);
	}
	const isReady = $derived(moved !== undefined || layout.tabs.length === 0 || section !== '');
</script>

<Dialog bind:open title={moved === undefined ? 'Move to' : 'Move section to'} class="max-w-96">
	<div class="flex flex-col gap-4">
		{#if layout.tabs.length > 1}
			<Field id="move-tab" label="Tab">
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={tab}
						onchange={(next) => {
							section =
								layout.tabs.find(({ handle }) => handle === next)?.sections[0]?.handle ?? '';
							before = '';
						}}
						options={tabs}
					/>
				{/snippet}
			</Field>
		{/if}
		{#if moved === undefined}
			{#if layout.tabs.length > 0}
				<Field
					id="move-section"
					label="Section"
					hint={sections.length === 0 ? 'This tab has no sections yet.' : undefined}
				>
					{#snippet children(control)}
						<Select
							{...control}
							bind:value={section}
							onchange={() => (before = '')}
							options={sections}
						/>
					{/snippet}
				</Field>
			{/if}
			<Field id="move-place" label="Place">
				{#snippet children(control)}
					<Select {...control} bind:value={before} options={places} placeholder="At the end" />
				{/snippet}
			</Field>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button onclick={move} disabled={!isReady}>
			{moved !== undefined ? 'Move section' : keys.length === 1 ? 'Move field' : 'Move fields'}
		</Button>
	{/snippet}
</Dialog>
