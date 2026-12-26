<script lang="ts">
	import Asterisk from '@lucide/svelte/icons/asterisk';
	import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
	import Plus from '@lucide/svelte/icons/plus';
	import Split from '@lucide/svelte/icons/split';
	import { labelOf } from '../../blueprint-draft.ts';
	import { formTypes, isFormType, widthOfField, type FormField } from '../../form-fields.ts';
	import CanvasCard from '../builder-parts/CanvasCard.svelte';
	import { placeUnder } from '../builder-parts/card-place.ts';
	import InsertMark from '../builder-parts/InsertMark.svelte';
	import MoveNotes from '../builder-parts/MoveNotes.svelte';
	import type { FormBuilder } from './form-builder.svelte.ts';
	import { formIconOf } from './form-icons.ts';
	import { spanOf } from '../spans.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	/** The name of the form and its fields as cards. */
	let { builder, onadd }: { builder: FormBuilder; onadd: () => void } = $props();
	const { fields, mayEdit, moving, selected } = $derived(builder);

	const typeOf = ({ type }: FormField) => (isFormType(type) ? formTypes[type].label : type);
	const flagsOf = (field: FormField) =>
		[
			typeOf(field),
			field.required && 'required',
			field.conditions?.length && 'has conditions',
			builder.hasError(field.id) && 'needs attention',
		]
			.filter(Boolean)
			.join(', ');

	function ondragover(event: DragEvent) {
		if (!moving || moving.byKeyboard) return;
		event.preventDefault();
		const rest = fields.filter(({ id }) => id !== moving.id);
		const place = placeUnder(
			event,
			rest.map(({ id }) => id),
		);
		if (place === 'mark') return;
		if (place !== 'beside') return builder.aim(place.before);
		// Under all cards, not in a gap between them.
		const list = event.currentTarget as HTMLElement;
		const last = list.lastElementChild?.getBoundingClientRect();
		if (last && event.clientY > last.bottom) builder.aim(undefined);
	}
</script>

<Card as="section" padding={6} aria-label="Form" class="@container min-w-0 flex-[1_1_30rem]">
	<div class="grid grid-cols-2 gap-4 border-b pb-4 max-sm:grid-cols-1">
		<Field id="form-title" label="Title" error={builder.errorOf(undefined, 'title')}>
			{#snippet children(control)}
				<Input
					{...control}
					bind:value={builder.title}
					oninput={() => builder.forget(undefined, ['title'])}
					readonly={!mayEdit}
					autocomplete="off"
				/>
			{/snippet}
		</Field>
		<Field id="form-handle" label="Handle" error={builder.errorOf(undefined, 'handle')}>
			{#snippet children(control)}
				<Input
					{...control}
					bind:value={builder.handle}
					oninput={() => builder.forget(undefined, ['handle'])}
					readonly={!mayEdit}
					autocomplete="off"
					spellcheck={false}
				/>
			{/snippet}
		</Field>
	</div>
	<div class="my-4 flex min-h-8 items-center justify-between gap-4">
		<h2 class="font-display text-2xl font-semibold">Fields</h2>
		{#if mayEdit}
			<Button id="add-field" variant="outline" onclick={onadd}>
				<Plus aria-hidden="true" />
				Add field
			</Button>
		{/if}
	</div>
	<MoveNotes spoken={builder.spoken} />
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<ul
		aria-label="Fields"
		class="grid grid-cols-12 gap-3"
		{ondragover}
		ondrop={(event) => {
			event.preventDefault();
			builder.drop();
		}}
	>
		{#each fields as field (field.id)}
			{const { id } = $derived(field)}
			{const width = $derived(widthOfField(field))}
			{#if moving?.before === id}<InsertMark before={builder.nameOf(id)} />{/if}
			<CanvasCard
				key={id}
				name={labelOf(field)}
				title={labelOf(field) || 'No label'}
				handle={field.handle}
				flags={flagsOf(field)}
				{width}
				span={spanOf({ type: field.type, width })}
				icon={formIconOf(field.type)}
				chosen={selected === id}
				lifted={moving?.id === id}
				{mayEdit}
				{moving}
				onpick={(byKeyboard) => builder.pick(id, byKeyboard)}
				onstep={(by) => builder.step(by)}
				ondrop={() => builder.drop()}
				oncancel={builder.cancelMove}
				onrefocus={() => void builder.focus(`move-${id}`)}
				onchoose={() => (builder.selected = id)}
			>
				{#snippet marks()}
					{#if builder.hasError(id)}<CircleAlert class="text-danger-text" />{/if}
					{#if field.conditions?.length}<Split />{/if}
					{#if field.required}<Asterisk />{/if}
				{/snippet}
			</CanvasCard>
		{/each}
		{#if moving && moving.before === undefined}<InsertMark />{/if}
	</ul>
	<p class="mt-4 text-muted-foreground">
		{#if fields.length === 0}
			This form has no fields yet.
		{:else if mayEdit}
			Drag a field to reorder it. Select a field to edit its settings.
		{:else}
			Select a field to see its settings.
		{/if}
	</p>
</Card>
