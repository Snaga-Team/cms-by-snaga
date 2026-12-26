<script lang="ts">
	import type { StyleRow, StyleProperty } from '../../style-properties.ts';
	import type { StyleValue } from '../../styles.ts';
	import { groupOf } from '../../theme.ts';
	import type { Cell, Design } from './design.svelte.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Select from '../ui/Select.svelte';
	import StyleInput from './StyleInput.svelte';
	import StyleToggles from './StyleToggles.svelte';
	import VariablePicker from './VariablePicker.svelte';

	/** The control of one value: toggles, a list, a color or a field, with the variables for it. */
	interface Props {
		design: Design;
		shared: SharedStyles;
		row: Pick<StyleRow, 'control' | 'options' | 'isSegmented' | 'presets'>;
		cell: Cell;
		/** Other properties than those of the cell get the value. */
		onset?: (value: StyleValue | null) => void;
		autofocus?: boolean;
	}
	let { design, shared, row, cell, onset, autofocus = false }: Props = $props();

	const { label, properties, value, inherited, seen, css, variable, isOwn } = $derived(cell);
	const property = $derived<StyleProperty>(properties[0]!);
	const readonly = $derived(design.readonly);
	const put = (next: StyleValue | null) => (onset ? onset(next) : design.put(properties, next));

	const group = $derived(shared.library && groupOf(property));
	/** The variable stands in place of the field. An inherited one leaves the field to type in. */
	const isWhole = $derived(
		group !== undefined &&
			((variable !== undefined && isOwn) || shared.library?.policies[group] === 'strict'),
	);
	const color = $derived(variable?.value ?? seen);
	const isColumn = $derived(
		(property === 'align-self' ? (design.look?.parentDirection ?? '') : '').startsWith('column'),
	);
	const optionLabel = (value: string) =>
		row.options?.find((option) => option.value === value)?.label ?? value;
</script>

{#snippet variables()}
	<VariablePicker
		{shared}
		group={group!}
		{properties}
		{label}
		value={css}
		{isOwn}
		{isWhole}
		{readonly}
		onset={put}
	/>
{/snippet}
{#if row.control === 'color' && (seen || !isWhole)}
	<!-- The field of the browser shows black for a color that is transparent. -->
	<label
		class={[
			'relative size-8 shrink-0 border border-input focus-within:border-ring',
			'bg-[repeating-conic-gradient(var(--border)_0_25%,transparent_0_50%)] bg-size-[8px_8px]',
			!isWhole && !readonly && 'cursor-pointer',
		]}
	>
		<span class="absolute inset-0" style:background-color={color}></span>
		{#if !isWhole}
			<input
				type="color"
				aria-label="{label}, picker"
				value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#000000'}
				disabled={readonly}
				onchange={(event) => put(event.currentTarget.value)}
				class="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
			/>
		{/if}
	</label>
{/if}
{#if isWhole}
	{@render variables()}
{:else if row.isSegmented && row.options}
	<StyleToggles
		{label}
		{property}
		options={row.options}
		value={seen}
		{isOwn}
		{readonly}
		{isColumn}
		onset={put}
	/>
{:else if row.options}
	<Select
		aria-label={label}
		{value}
		options={row.options}
		placeholder={seen ? inherited.replace(seen, optionLabel(seen)) : inherited || 'Default'}
		disabled={readonly}
		class={['min-w-0 flex-1', isOwn && 'border-brand-secondary!'].filter(Boolean).join(' ')}
		onchange={(next) => next && next !== value && put(next)}
	/>
{:else}
	<StyleInput
		{property}
		{label}
		control={row.control}
		{value}
		placeholder={inherited}
		start={variable?.value ?? seen}
		{isOwn}
		{readonly}
		{autofocus}
		presets={row.presets}
		action={group && !readonly ? variables : undefined}
		onset={put}
	/>
{/if}
{#if group && !isWhole && row.options}
	<span class="text-muted-foreground">{@render variables()}</span>
{/if}
