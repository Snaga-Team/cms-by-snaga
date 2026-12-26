<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { onMount } from 'svelte';
	import {
		BODY,
		elementsIn,
		labelOfComponent,
		nodeAt,
		own,
		PAGE_BODY,
		SHARED,
	} from '../../composition.ts';
	import type { CanvasView } from './canvas-view.svelte.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import ElementIcon from './ElementIcon.svelte';
	import { lookOf, nodesOf, type EditorField } from './elements.ts';
	import { count } from '../format.ts';
	import { nodeFor, type NewThing, type Structure } from './structure.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Disclosure from '../ui/Disclosure.svelte';
	import Input from '../ui/Input.svelte';

	/** New elements: one click puts them near the chosen one, or they are dragged to a place. */
	interface Props {
		form: DraftForm;
		view: CanvasView;
		structure: Structure;
		selected: string | undefined;
	}
	let { form, view, structure, selected }: Props = $props();

	const target = $derived(structure.adding?.target);
	const field = $derived(target?.field ?? structure.fieldNear(selected));
	const slot = $derived.by(() => {
		if (!target?.place.parent) return undefined;
		const node = nodeAt(nodesOf(form, target.field), target.place.parent);
		const info = node && own(target.field.components, node.component);
		return info && own(info.slots, target.place.slot);
	});
	let query = $state('');
	let search = $state<HTMLInputElement | null>(null);
	onMount(() => search?.focus());
	const wanted = $derived(query.trim().toLowerCase());

	const hasBody = $derived(
		field !== undefined &&
			elementsIn(nodesOf(form, field)).some(({ node }) => node.component === BODY),
	);
	interface Item extends NewThing {
		key: string;
		label: string;
		group: string;
	}
	/** Shared sections stand among the components by their own names. */
	function things({ components }: EditorField): Item[] {
		const own = Object.entries(components)
			.filter(([component]) => component !== SHARED && component !== PAGE_BODY)
			// A template has one, so it is offered only while it is missing.
			.filter(([component]) => component !== BODY || !hasBody)
			.map(([component, { label, group }]) => ({ key: component, component, label, group }));
		const sections = Object.hasOwn(components, SHARED) ? form.sectionChoices : [];
		return [
			...own,
			...sections.map(({ handle, title }) => ({
				key: `${SHARED}/${handle}`,
				component: SHARED,
				section: { handle, title },
				label: title,
				group: 'Shared sections',
			})),
		];
	}
	const items = $derived(
		field
			? things(field)
					.filter(({ label }) => label.toLowerCase().includes(wanted))
					.map((thing) => ({
						...thing,
						refused:
							target &&
							structure.problem(field, [
								{ do: 'insert', node: nodeFor(field, thing), to: target.place },
							]),
					}))
			: [],
	);
	const fitting = $derived(items.filter(({ refused }) => refused === undefined));
	/** What the person looks for exists, but not for this place. */
	const refused = $derived(wanted && fitting.length === 0 ? items[0]?.refused : undefined);
	const suitable = $derived(refused ? (slot?.accepts ?? []) : []);
	/** A search looks in the folded groups too. */
	const isOpen = (group: string) => wanted !== '' || !view.folded.includes(group);
	/** Enter adds what is called exactly so, or the first that is seen. */
	const first = $derived(
		fitting.find(({ label }) => label.toLowerCase() === wanted) ??
			fitting.find(({ group }) => isOpen(group)),
	);
	const groups = $derived([...new Set(fitting.map(({ group }) => group))]);

	const add = (thing: NewThing) => field && structure.add(field, thing, selected);
	function close() {
		structure.adding = undefined;
		structure.focusLayer(selected);
	}
</script>

{#snippet tile(thing: NewThing, label: string)}
	<button
		type="button"
		draggable={!target}
		ondragstart={(event) => {
			if (!structure.start(thing, selected)) return event.preventDefault();
			// Firefox starts a drag only with data.
			event.dataTransfer?.setData('text/plain', label);
		}}
		ondragend={structure.cancel}
		onclick={() => add(thing)}
		title={label}
		class="group flex min-w-0 cursor-pointer flex-col gap-1 text-center text-xs"
	>
		<span
			class="flex h-14 items-center justify-center border border-transparent bg-secondary group-hover:border-input"
		>
			{#if field}<ElementIcon
					look={lookOf(field.components, thing.component)}
					class="size-5"
				/>{/if}
		</span>
		<span class="line-clamp-2 wrap-anywhere">{label}</span>
	</button>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
	class="flex min-h-0 flex-col border-r bg-card text-card-foreground"
	aria-labelledby="add-elements"
	onkeydown={(event) => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		close();
	}}
>
	<div class="flex h-15 shrink-0 items-center justify-between gap-2 border-b px-3">
		<h2 id="add-elements" class="min-w-0 truncate text-base font-bold">
			{target?.title ?? 'Add elements'}
		</h2>
		<Button variant="ghost" size="icon" aria-label="Back to layers" onclick={close}>
			<X aria-hidden="true" />
		</Button>
	</div>
	<form
		class="border-b p-2"
		onsubmit={(event) => {
			event.preventDefault();
			if (first) add(first);
		}}
	>
		<Input
			type="search"
			class="w-full"
			aria-label="Search elements"
			placeholder="Search elements"
			bind:ref={search}
			bind:value={query}
		/>
	</form>
	<div class="min-h-0 flex-1 overflow-y-auto p-2">
		{#if slot && (slot.max !== undefined || slot.accepts)}
			<p class="mb-3 px-1 text-muted-foreground">
				{slot.min ? 'Required' : 'Optional'} slot{slot.max === undefined
					? ''
					: ` · ${count(slot.max, 'element')} at most`}
			</p>
		{/if}
		{#each groups as group (group)}
			<section class={isOpen(group) ? 'mb-4' : undefined} aria-label={group}>
				{#if wanted}
					<Caption as="h3" tracked class="mb-2 px-1">{group}</Caption>
				{:else}
					<h3 class="px-1">
						<Disclosure open={isOpen(group)} onclick={() => view.fold(group)}>
							<Caption as="span" tracked>{group}</Caption>
						</Disclosure>
					</h3>
				{/if}
				{#if isOpen(group)}
					<div class="grid grid-cols-3 gap-x-2 gap-y-3">
						{#each fitting.filter((one) => one.group === group) as thing (thing.key)}
							{@render tile(thing, thing.label)}
						{/each}
					</div>
				{/if}
			</section>
		{/each}
		{#if refused}
			<Alert variant="warning">{refused}.</Alert>
			{#if field && suitable.length > 0}
				<div class="mt-3 grid grid-cols-3 gap-x-2 gap-y-3">
					{#each suitable as component (component)}
						{@render tile({ component }, labelOfComponent(field.components, component))}
					{/each}
				</div>
			{/if}
		{:else if fitting.length === 0}
			<p class="p-1 text-muted-foreground" role="status">
				{wanted ? 'No elements match.' : (items[0]?.refused ?? 'Nothing fits here.')}
			</p>
		{/if}
	</div>
</section>
