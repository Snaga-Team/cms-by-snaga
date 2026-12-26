<script lang="ts">
	import { CHILDREN, elementsIn, labelOfNode, nodeAt, own } from '../../composition.ts';
	import { listAt, type Place } from '../../arrangement.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import ElementIcon from './ElementIcon.svelte';
	import { lookOf, nodesOf, summaryOf, type ChosenElement } from './elements.ts';
	import type { Structure } from './structure.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';

	/** Another place for an element without dragging it. */
	interface Props {
		form: DraftForm;
		structure: Structure;
		element: ChosenElement;
		title: string;
	}
	let { form, structure, element, title }: Props = $props();
	const { field, node, label } = $derived(element);
	const nodes = $derived(nodesOf(form, field));

	let query = $state('');
	/** `<element>/<slot>`, and nothing before the slash for the page itself. */
	let chosen = $state('');
	let before = $state('');

	const containers = $derived([
		{ key: `/${CHILDREN}`, label: title, summary: '', level: 0, look: undefined },
		...elementsIn(nodes).flatMap(({ node: around, parents }) => {
			if ([...parents, around].some(({ id }) => id === node.id)) return [];
			const slots = own(field.components, around.component)?.slots ?? {};
			return Object.entries(slots).map(([slot, info]) => ({
				key: `${around.id}/${slot}`,
				label:
					labelOfNode(field.components, around) + (slot === CHILDREN ? '' : ` · ${info.label}`),
				summary: summaryOf(field, around, form.names),
				level: parents.length + 1,
				look: lookOf(field.components, around.component),
			}));
		}),
	]);
	const found = $derived(
		containers.filter(({ label, summary }) =>
			`${label} ${summary}`.toLowerCase().includes(query.trim().toLowerCase()),
		),
	);
	const place = $derived.by((): Place | undefined => {
		if (!chosen) return undefined;
		const [parent, slot] = chosen.split('/') as [string, string];
		return { parent: parent || undefined, slot, before: before || undefined };
	});
	const neighbours = $derived(
		((place && listAt(nodes, place)) ?? []).filter(({ id }) => id !== node.id),
	);
	const refused = $derived(
		place && structure.problem(field, [{ do: 'move', id: node.id, to: place }]),
	);
</script>

<Dialog
	bind:open={() => true, (open) => !open && (structure.moving = undefined)}
	title="Move {label}"
	focus="find-container"
>
	<Input
		id="find-container"
		type="search"
		class="w-full"
		aria-label="Find container"
		placeholder="Find container"
		bind:value={query}
	/>
	<div class="mt-3 max-h-72 overflow-y-auto border" role="radiogroup" aria-label="Container">
		{#each found as { key, label, summary, level, look } (key)}
			<label
				class="flex h-9 cursor-pointer items-center gap-2 border-l-2 border-transparent pr-3 font-medium has-checked:border-primary has-checked:bg-muted has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring hover:bg-muted"
				style:padding-left="calc(var(--spacing) * {3 + level * 3})"
			>
				<input
					type="radio"
					class="sr-only"
					name="container"
					value={key}
					checked={chosen === key}
					onchange={() => {
						chosen = key;
						before = '';
					}}
				/>
				{#if look}<ElementIcon {look} class="size-4 shrink-0 text-muted-foreground" />{/if}
				<span class="shrink-0">{label}</span>
				<span class="min-w-0 truncate font-normal text-muted-foreground">{summary}</span>
			</label>
		{:else}
			<p class="p-3 text-muted-foreground" role="status">No containers match.</p>
		{/each}
	</div>
	{#if neighbours.length > 0}
		<div class="mt-3 flex items-center justify-between gap-4">
			<span aria-hidden="true">Position</span>
			<Select
				class="w-60"
				aria-label="Position"
				bind:value={before}
				emptyLabel="Last"
				placeholder="Last"
				options={neighbours.map((one) => ({
					value: one.id,
					label: `Before ${[labelOfNode(field.components, one), summaryOf(field, one, form.names)].filter(Boolean).join(' · ')}`,
				}))}
			/>
		</div>
	{/if}
	{#if refused !== undefined}
		<div class="mt-3"><Alert variant="warning">{refused}.</Alert></div>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (structure.moving = undefined)}>Cancel</Button>
		<Button
			disabled={!place || refused !== undefined || !nodeAt(nodes, node.id)}
			onclick={() => {
				const { path } = element;
				if (!place) return;
				structure.moving = undefined;
				if (structure.move(path, place)) structure.focusLayer(path);
			}}
		>
			Move here
		</Button>
	{/snippet}
</Dialog>
