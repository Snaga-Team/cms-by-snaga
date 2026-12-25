<script lang="ts">
	import { labelOf } from '../../blueprint-draft.ts';
	import type { Condition } from '../../conditions.ts';
	import {
		asRaw,
		formActions,
		formTypeNames,
		formTypes,
		isFormType,
		widthOfField,
		type FormField,
		type FormFieldType,
	} from '../../form-fields.ts';
	import InspectorShell from '../builder-parts/InspectorShell.svelte';
	import NumberSetting from '../builder-parts/NumberSetting.svelte';
	import OptionRows from '../builder-parts/OptionRows.svelte';
	import { nextOption } from '../builder-parts/next-option.ts';
	import TextareaSetting from '../builder-parts/TextareaSetting.svelte';
	import TextSetting from '../builder-parts/TextSetting.svelte';
	import WidthSetting from '../builder-parts/WidthSetting.svelte';
	import type { FormBuilder } from './form-builder.svelte.ts';
	import Caption from '../ui/Caption.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';
	import ConditionsEditor from '../blueprints/ConditionsEditor.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';

	/** Settings of the open field. Every edit goes straight to the draft. */
	interface Props {
		builder: FormBuilder;
		field: FormField;
		onmove: () => void;
	}
	let { builder, field, onmove }: Props = $props();
	const { id, type } = $derived(field);
	const readonly = $derived(!builder.mayEdit);
	const settings = $derived(isFormType(type) ? formTypes[type].settings : new Set<string>());
	const isMany = $derived(type === 'checkboxes' || field.multiple === true);
	const isNumber = $derived(type === 'number');
	const problem = $derived(builder.removeProblem(id));

	const set = (name: string, value: unknown) => builder.patch(id, { [name]: value });
	const text = (name: string) => (field[name] === undefined ? '' : String(field[name]));
	const errorOf = (name: string) => builder.errorOf(id, name);
	const typeNames: Partial<Record<FormFieldType, string>> = { email: 'Email address' };

	type Option = { value: string; label: string };
	const options = $derived((field.options ?? []) as Option[]);
	const setOptions = (next: Option[]) => set('options', next);
	function addOption() {
		setOptions([...options, nextOption(options)]);
		void builder.focus(`setting-options-${options.length - 1}-label`);
	}
	function moveOption(index: number, by: 1 | -1) {
		const next = [...options];
		next.splice(index + by, 0, ...next.splice(index, 1));
		setOptions(next);
		void builder.focus(`setting-options-${index + by}-label`);
	}
	/** Conditions name fields by id here. */
	const sources = $derived(
		builder.fields
			.filter((one) => one.id !== id)
			.map((one) => ({ ...asRaw(one), handle: one.id, label: labelOf(one) })),
	);
</script>

{#snippet line(name: string, label: string)}
	<TextSetting
		{name}
		{label}
		error={errorOf(name)}
		value={text(name)}
		{readonly}
		onchange={(next) => set(name, next)}
	/>
{/snippet}
{#snippet number(name: string, label: string)}
	<NumberSetting
		{name}
		{label}
		error={errorOf(name)}
		value={text(name)}
		{readonly}
		autocomplete="off"
		onchange={(next) => set(name, next)}
	/>
{/snippet}
{#snippet flag(name: string, label: string)}
	<div>
		<div class="flex min-h-6 items-center gap-3">
			<Switch
				id="setting-{name}"
				bind:checked={() => field[name] === true, (on) => set(name, on || undefined)}
				disabled={readonly}
				aria-describedby={errorOf(name) ? `setting-${name}-error` : undefined}
			/>
			<label for="setting-{name}">{label}</label>
		</div>
		{#if errorOf(name)}
			<p id="setting-{name}-error" class="mt-1 text-danger-text">{errorOf(name)}</p>
		{/if}
	</div>
{/snippet}

<InspectorShell padding={6} aria-label="Field settings">
	<div class="mb-4 flex items-center justify-between gap-4 border-b pb-4">
		<div class="min-w-0">
			<Caption tracked>
				Field / {String(builder.index + 1).padStart(2, '0')}
			</Caption>
			<h2 class="mt-1 truncate font-display text-2xl font-semibold">
				{labelOf(field) || 'No label'}
			</h2>
		</div>
		{#if !readonly}
			<ActionsMenu label="Field actions" variant="outline" size="icon-sm">
				<MenuItem onSelect={onmove}>Move to…</MenuItem>
				<MenuItem onSelect={() => builder.duplicate(id)}>Duplicate field</MenuItem>
				<MenuItem danger disabled={problem !== undefined} onSelect={() => builder.remove(id)}>
					Remove field
				</MenuItem>
				{#if problem}
					<p class="max-w-64 px-1.5 py-1 text-xs text-muted-foreground">{problem}</p>
				{/if}
			</ActionsMenu>
		{/if}
	</div>
	<div class="flex flex-col gap-4">
		<Field id="setting-label" label="Label" error={errorOf('label')}>
			{#snippet children(control)}
				<Input
					{...control}
					bind:value={() => labelOf(field), (next: string) => builder.label(id, next)}
					{readonly}
					autocomplete="off"
				/>
			{/snippet}
		</Field>
		<Field id="setting-handle" label="Handle" error={errorOf('handle')}>
			{#snippet children(control)}
				<Input
					{...control}
					bind:value={() => field.handle, (handle: string) => builder.patch(id, { handle })}
					{readonly}
					autocomplete="off"
					spellcheck={false}
				/>
			{/snippet}
		</Field>
		<Field id="setting-type" label="Type" error={errorOf('type')}>
			{#snippet children(control)}
				<Select
					{...control}
					value={type}
					onchange={(next) => builder.retype(id, next as FormFieldType)}
					options={formTypeNames.map((value) => ({
						value,
						label: typeNames[value] ?? formTypes[value].label,
					}))}
					disabled={readonly}
				/>
			{/snippet}
		</Field>
		<WidthSetting
			value={String(widthOfField(field))}
			error={errorOf('width')}
			disabled={readonly}
			onchange={(width) => builder.patch(id, { width })}
		/>
		{#if settings.has('options')}
			<OptionRows
				name="options"
				legend="Options"
				addLabel="Add option"
				rows={options}
				{readonly}
				error={errorOf('options')}
				labelError={(index) => errorOf(`options.${index}.label`)}
				valueError={(index) => errorOf(`options.${index}.value`)}
				onchange={setOptions}
				onadd={addOption}
				onmove={moveOption}
			/>
		{/if}
		{#if settings.has('multiple')}{@render flag('multiple', 'Several answers')}{/if}
		{@render flag('required', 'Required')}
		{@render line('error', 'Error message')}
		<TextareaSetting
			name="instructions"
			label="Instructions"
			error={errorOf('instructions')}
			value={text('instructions')}
			{readonly}
			onchange={(next) => set('instructions', next)}
		/>
		{#if settings.has('placeholder')}{@render line('placeholder', 'Placeholder')}{/if}
		{#if settings.has('max_length')}
			<div class="grid grid-cols-2 gap-3">
				{#if settings.has('min_length')}{@render number('min_length', 'Min length')}{/if}
				{@render number('max_length', 'Max length')}
			</div>
		{/if}
		{#if isNumber || isMany}
			<div class="grid grid-cols-2 gap-3">
				{@render number('min', isNumber ? 'Min' : 'Min answers')}
				{@render number('max', isNumber ? 'Max' : 'Max answers')}
			</div>
		{/if}
		{#if isNumber}
			{@render number('step', 'Step')}
			{@render flag('integer', 'Whole numbers only')}
		{/if}
		{#if settings.has('rows')}{@render number('rows', 'Visible rows')}{/if}
		{#if settings.has('format')}
			<Field id="setting-format" label="Format" error={errorOf('format')}>
				{#snippet children(control)}
					<Select
						{...control}
						value={text('format')}
						onchange={(next) => set('format', next || undefined)}
						emptyLabel="Any text"
						placeholder="Any text"
						options={[
							{ value: 'phone', label: 'Phone' },
							{ value: 'url', label: 'URL' },
						]}
						disabled={readonly}
					/>
				{/snippet}
			</Field>
		{/if}
		<section
			id="setting-conditions"
			tabindex="-1"
			aria-label="Conditions"
			class="flex flex-col gap-4 border-t pt-4"
		>
			<h3 class="text-base font-semibold">Conditions</h3>
			{#if errorOf('conditions')}<p class="text-danger-text">{errorOf('conditions')}</p>{/if}
			<ConditionsEditor
				conditions={(field.conditions ?? []) as Condition[]}
				fields={sources}
				thing="field"
				allowed={formActions}
				{readonly}
				onchange={(conditions) => set('conditions', conditions)}
			/>
		</section>
	</div>
</InspectorShell>
