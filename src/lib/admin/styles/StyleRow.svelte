<script lang="ts">
	import { Lock, RotateCcw, SlidersHorizontal } from '@lucide/svelte';
	import { Popover } from 'bits-ui';
	import type { StyleProperty, StyleRow } from '../../style-properties.ts';
	import { propertiesOf } from '../../style-properties.ts';
	import {
		BASE,
		breakpoints,
		states,
		type Breakpoint,
		type Found,
		type Layer,
		type State,
		type StyleValue,
	} from '../../styles.ts';
	import { groupOf } from '../../theme.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Select from '../ui/Select.svelte';
	import StyleInput from './StyleInput.svelte';
	import VariablePicker from './VariablePicker.svelte';

	/** One line of the panel: a value, where it comes from, and the way back. */
	interface Props {
		row: StyleRow;
		shared: SharedStyles;
		breakpoint: Breakpoint;
		state: State;
		/** The layer that is changed here: the element itself, a class or a base. */
		own: Layer;
		/** What is seen first, then everything under it. */
		sourcesOf: (property: StyleProperty) => Found[];
		show: (value: StyleValue) => string;
		readonly: boolean;
		onset: (values: Record<StyleProperty, StyleValue | null>) => void;
		/** Opens the library. Undefined: the person does not see it. */
		onimage: (() => void) | undefined;
	}
	let {
		row,
		shared,
		breakpoint,
		state: at,
		own,
		sourcesOf,
		show,
		readonly,
		onset,
		onimage,
	}: Props = $props();

	const all = $derived(propertiesOf(row));
	const isHere = (found: Found | undefined) =>
		found?.layer === own && found.breakpoint === breakpoint && found.state === at;
	const labelOfWidth = (width: Breakpoint) =>
		breakpoints.find(({ handle }) => handle === width)!.label;
	const labelOfState = (state: State) => states.find(({ handle }) => handle === state)!.label;

	interface Cell {
		label: string;
		properties: StyleProperty[];
		value: string;
		inherited: string;
		/** The same without its place. */
		seen: string;
		/** As CSS, with the name of a variable in it. */
		css: string;
		isOwn: boolean;
	}
	function cellOf(label: string, properties: StyleProperty[]): Cell {
		const found = properties.map((property) => sourcesOf(property)[0]);
		const texts = new Set(found.map((one) => (one ? show(one.value) : '')));
		const seen = texts.size > 1 ? 'Mixed' : [...texts][0]!;
		const [first] = found;
		const isOwn = found.some(isHere);
		const place =
			first &&
			first.layer === own &&
			!isOwn &&
			[
				first.breakpoint !== breakpoint && labelOfWidth(first.breakpoint),
				first.state !== at && at !== 'default' && first.breakpoint === breakpoint && 'Default',
			].filter(Boolean)[0];
		return {
			label,
			properties,
			value: isOwn && texts.size === 1 && found.every(isHere) ? seen : '',
			inherited: seen && texts.size === 1 && place ? `${seen} · ${place}` : seen,
			seen: texts.size > 1 ? '' : seen,
			css: texts.size === 1 && typeof first?.value === 'string' ? first.value : '',
			isOwn,
		};
	}
	const joined = $derived(
		row.parts.map(({ label, properties }) =>
			cellOf(label ? `${row.label}, ${label}` : row.label, properties),
		),
	);
	/** Undefined: as the values need it. */
	let wantsEach = $state<boolean>();
	const isEach = $derived(
		row.each !== undefined && (wantsEach ?? joined.some(({ inherited }) => inherited === 'Mixed')),
	);
	const cells = $derived(
		isEach
			? row.each!.map(({ label, property }) =>
					cellOf(`${row.label}, ${label.toLowerCase()}`, [property]),
				)
			: joined,
	);
	const isOwn = $derived(joined.some((cell) => cell.isOwn));
	const same = (properties: StyleProperty[], value: StyleValue | null) =>
		onset(Object.fromEntries(properties.map((property) => [property, value])));

	/** Sides that differ have a history of their own, so the popover tells about the first one. */
	const history = $derived(sourcesOf(all[0]!));
	const next = $derived(history.find((one) => !isHere(one)));
	const placeOf = ({ layer, breakpoint, state }: Found) =>
		[
			layer.label,
			!layer.isCode && breakpoint !== BASE && labelOfWidth(breakpoint),
			!layer.isCode && state !== 'default' && labelOfState(state),
		]
			.filter(Boolean)
			.join(' · ');
	const hex = (text: string) => (/^#[0-9a-f]{6}$/i.test(text) ? text : '#000000');
	const optionLabel = (value: string) =>
		row.options?.find((option) => option.value === value)?.label ?? value;
</script>

{#snippet control({ label, properties, value, inherited, seen, css, isOwn }: Cell)}
	{const group = $derived(shared.library && groupOf(properties[0]!))}
	{const isWhole = $derived(
		group !== undefined &&
			(shared.variableOf(css) !== undefined || shared.library?.policies[group] === 'strict'),
	)}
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
			onset={(next) => same(properties, next)}
		/>
	{/snippet}
	{#if isWhole}
		{#if row.control === 'color' && css}
			<span
				class="size-8 shrink-0 border"
				style:background-color={shared.variableOf(css)?.value ?? css}
				aria-hidden="true"
			></span>
		{/if}
	{:else if row.isSegmented}
		<div role="group" aria-label={label} class="flex flex-1 gap-0.5 bg-muted p-0.5">
			{#each row.options! as option (option.value)}
				<button
					type="button"
					aria-pressed={seen === option.value}
					disabled={readonly}
					class={[
						'h-7 flex-1 cursor-pointer border border-transparent px-1 text-xs disabled:cursor-default',
						'aria-pressed:bg-background aria-pressed:font-medium',
						isOwn && 'aria-pressed:border-brand-secondary',
					]}
					onclick={() => same(properties, option.value)}
				>
					{option.label}
				</button>
			{/each}
		</div>
	{:else if row.options}
		<Select
			aria-label={label}
			{value}
			options={row.options}
			placeholder={seen ? inherited.replace(seen, optionLabel(seen)) : inherited || 'Default'}
			disabled={readonly}
			class={['min-w-0 flex-1', isOwn && 'border-brand-secondary!'].filter(Boolean).join(' ')}
			onchange={(next) => next && next !== value && same(properties, next)}
		/>
	{:else}
		{#if row.control === 'color'}
			<input
				type="color"
				aria-label="{label}, picker"
				value={hex(seen)}
				disabled={readonly}
				onchange={(event) => same(properties, event.currentTarget.value)}
				class="h-8 w-8 shrink-0 cursor-pointer border border-input bg-background p-0.5 disabled:cursor-default"
			/>
		{/if}
		<StyleInput
			property={properties[0]!}
			{label}
			control={row.control}
			{value}
			placeholder={inherited}
			start={seen}
			{isOwn}
			{readonly}
			action={group && !readonly ? variables : undefined}
			onset={(next) => same(properties, next)}
		/>
	{/if}
	{#if group && (isWhole || row.isSegmented || row.options)}{@render variables()}{/if}
{/snippet}

<div class="flex items-start gap-2" data-style={row.id}>
	<Popover.Root>
		<Popover.Trigger>
			{#snippet child({ props })}
				<button
					{...props}
					type="button"
					aria-label={isOwn ? `${row.label}, changed here` : row.label}
					title="Where the value comes from"
					class={[
						'min-h-8 w-24 shrink-0 cursor-pointer text-left hover:text-foreground',
						isOwn ? 'text-brand-secondary' : 'text-muted-foreground',
					]}
				>
					{row.label}
				</button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Portal>
			<Popover.Content
				side="left"
				align="start"
				sideOffset={12}
				aria-label="Sources of {row.label}"
				class="z-50 w-72 border bg-popover p-4 text-popover-foreground outline-none"
			>
				<h4 class="mb-3 font-semibold">
					{row.label}{joined[0]!.seen && ` · ${joined[0]!.seen}`}
				</h4>
				<ol class="flex flex-col gap-1">
					{#each history as found, index (index)}
						<li
							class={[
								'flex items-center justify-between gap-3 border px-2 py-1.5',
								index === 0 ? 'border-brand-secondary' : 'text-muted-foreground',
							]}
						>
							<span class="flex min-w-0 items-center gap-1.5">
								{placeOf(found)}
								{#if found.layer.isCode}
									<Lock class="size-3.5 shrink-0" aria-label="Set in the code of the site" />
								{/if}
							</span>
							<span class="truncate font-mono text-xs">{show(found.value) || '—'}</span>
						</li>
					{/each}
				</ol>
				{#if isOwn}
					<p class="mt-3 text-muted-foreground">
						{next && show(next.value)
							? `Reset returns it to ${show(next.value)}.`
							: 'Reset returns it to the code of the site.'}
					</p>
					{#if !readonly}
						<Popover.Close>
							{#snippet child({ props })}
								<Button {...props} variant="outline" class="mt-3" onclick={() => same(all, null)}>
									Reset property
								</Button>
							{/snippet}
						</Popover.Close>
					{/if}
				{/if}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
	<div class={['min-w-0 flex-1', isEach ? 'grid grid-cols-2 gap-2' : 'flex items-start gap-2']}>
		{#each cells as cell (cell.label)}
			{#if isEach}
				<div class="min-w-0">
					<p class="mb-1 text-xs text-muted-foreground first-letter:uppercase" aria-hidden="true">
						{cell.label.split(', ')[1]}
					</p>
					<div class="flex">{@render control(cell)}</div>
				</div>
			{:else}
				{@render control(cell)}
			{/if}
		{/each}
		{#if row.control === 'image' && onimage && !readonly}
			<Button variant="outline" size="sm" class="h-8!" onclick={onimage}>Choose</Button>
		{/if}
	</div>
	{#if row.each}
		<Button
			variant="ghost"
			size="icon-sm"
			class="mt-0.5 aria-pressed:border-border aria-pressed:bg-accent"
			aria-label="{row.label}, each one"
			title="Each one"
			aria-pressed={isEach}
			onclick={() => (wantsEach = !isEach)}
		>
			<SlidersHorizontal aria-hidden="true" />
		</Button>
	{/if}
	{#if isOwn && !readonly}
		<Button
			variant="ghost"
			size="icon-sm"
			class="mt-0.5 text-brand-secondary"
			aria-label="Reset {row.label}"
			title={next && show(next.value) ? `Reset to ${show(next.value)}` : 'Reset'}
			onclick={() => same(all, null)}
		>
			<RotateCcw aria-hidden="true" />
		</Button>
	{/if}
</div>
