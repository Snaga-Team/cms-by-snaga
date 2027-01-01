<script lang="ts">
	import { labelFrom } from '../../blueprint-draft.ts';
	import { BODY, labelOfComponent, PAGE_BODY, SHARED } from '../../composition.ts';
	import { showValue } from '../../merge.ts';
	import type { ChosenElement } from './elements.ts';
	import { count } from '../format.ts';
	import { affectedBy, lostIn, proposed, remapAll, replacements } from './remap.ts';
	import type { Structure } from './structure.svelte.ts';
	import type { PageForm } from '../templates/template-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	/**
	 * For a component that has changed or is gone: where the values go that the site does not show
	 * any more. The parent makes a new dialog for every element.
	 */
	interface Props {
		form: PageForm;
		structure: Structure;
		element: ChosenElement;
	}
	let { form, structure, element }: Props = $props();

	const { field, node } = $derived(element);
	const isGone = $derived(element.info === undefined);
	const label = $derived(labelOfComponent(field.components, node.component));
	const affected = $derived(
		affectedBy(field.components, structure.ownNodes(field), node.component),
	);
	let excluded = $state.raw<readonly string[]>([]);
	const included = $derived(affected.filter(({ id }) => !excluded.includes(id)));

	let replacement = $state('');
	const target = $derived(isGone ? replacement : node.component);
	const lost = $derived(lostIn(field.components, affected, target));
	/** By the old name. What the person has not chosen goes where it is proposed. */
	let chosen = $state.raw<Record<string, string>>({});
	const mapped = $derived({ ...proposed(lost), ...chosen });

	const operations = $derived(target ? remapAll(included, target, mapped) : []);
	const moves = $derived(isGone || Object.values(mapped).some((to) => to !== ''));
	const problem = $derived(
		operations.length > 0 ? structure.remapProblem(field, operations) : undefined,
	);
	const close = () => (structure.mapping = undefined);
</script>

<Dialog
	bind:open={() => true, (open) => !open && close()}
	title={isGone ? `Replace ${label}` : `${label} has changed`}
	description={isGone
		? 'The site no longer has this component. Choose what takes its place on this page.'
		: 'The component no longer has some of its properties. Choose where their values go.'}
>
	<div class="flex flex-col gap-6">
		{#if isGone}
			<Field id="map-component" label="Component">
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={replacement}
						options={replacements(field.components, [BODY, PAGE_BODY, SHARED])}
						placeholder="Choose a component"
						onchange={() => (chosen = {})}
					/>
				{/snippet}
			</Field>
		{/if}
		{#each lost as { prop, value, isBound, targets } (prop)}
			<Field
				id="map-{prop}"
				label="Map {labelFrom(prop)} to"
				hint={isBound ? 'Uses a source' : showValue(value, form.names).slice(0, 80)}
			>
				{#snippet children(control)}
					<Select
						{...control}
						value={mapped[prop] ?? ''}
						options={targets.map(({ handle, label }) => ({ value: handle, label }))}
						emptyLabel="Keep without showing"
						placeholder="Keep without showing"
						disabled={targets.length === 0}
						onchange={(to) => (chosen = { ...chosen, [prop]: to })}
					/>
				{/snippet}
			</Field>
		{/each}
		<fieldset>
			<legend class="mb-2 font-medium">Affected on this page</legend>
			<ul class="max-h-40 overflow-y-auto border p-3">
				{#each affected as one (one.id)}
					<li>
						<CheckboxRow
							class="min-h-8"
							checked={!excluded.includes(one.id)}
							onCheckedChange={(on) =>
								(excluded = on ? excluded.filter((id) => id !== one.id) : [...excluded, one.id])}
						>
							<span class="min-w-0 truncate">{form.labelOf(`${field.handle}.${one.id}`)}</span>
							<Caption verbatim as="span" class="ml-auto">{one.id}</Caption>
						</CheckboxRow>
					</li>
				{/each}
			</ul>
		</fieldset>
		{#if problem}<Alert>{problem}</Alert>{/if}
		<p class="text-muted-foreground">
			What is not mapped stays in the file. Undo brings everything back.
		</p>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={close}>Cancel</Button>
		<Button
			disabled={operations.length === 0 || !moves || problem !== undefined}
			onclick={() => structure.remap(field, operations)}
		>
			{isGone ? 'Replace' : 'Apply mapping'}
			{included.length > 1 ? `in ${count(included.length, 'element')}` : ''}
		</Button>
	{/snippet}
</Dialog>
