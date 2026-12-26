<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { tick, type ComponentProps } from 'svelte';
	import { page } from '$app/state';
	import { statesOf } from '../../conditions.ts';
	import { MAIN, sectionOf } from '../../field-types.ts';
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import { formInside, isValues, startValue } from '../../structure.ts';
	import type { FieldError } from '../api.ts';
	import { count } from '../format.ts';
	import { type Values } from '../../merge.ts';
	import { isEmpty } from '../../is-empty.ts';
	import { spanOf } from '../spans.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import EntryField from './EntryField.svelte';
	import { initially } from '../initially.ts';

	/** Fields of a group, or rows of a repeater with the same fields in each. */
	interface Props extends Pick<
		ComponentProps<typeof EntryField>,
		'names' | 'library' | 'taxonomies' | 'related' | 'readonly' | 'originName'
	> {
		/** Its handle is the path from the form: names of nested fields continue it. */
		field: Extract<FieldDefinition, { type: 'group' | 'repeater' }>;
		value: unknown;
		/** The value of the origin while the translation has none. */
		origin: unknown;
		/** All errors of the form. */
		errors: FieldError[];
		control: { id: string; 'aria-describedby': string | undefined };
	}
	let {
		field,
		value = $bindable(),
		origin,
		originName,
		errors,
		control,
		readonly,
		library,
		...rest
	}: Props = $props();

	const isRepeater = $derived(field.type === 'repeater');
	/** A translation has all of its own values or none: parts of two languages do not mix. */
	const inherited = $derived(isEmpty(value) ? origin : undefined);
	const form = $derived(formInside(field));
	const rows = $derived(Array.isArray(value) ? value.filter(isValues) : []);
	const originRows = $derived(Array.isArray(inherited) ? inherited.filter(isValues) : []);
	const atMost = $derived((field.type === 'repeater' && field.max) || Infinity);
	const mayMove = $derived(field.type === 'repeater' && field.ordering !== false);

	/** A row keeps its controls when it moves. */
	let last = 0;
	const fresh = (length: number) => Array.from({ length }, () => ++last);
	let keys = $state.raw(fresh(initially(() => rows.length)));
	$effect.pre(() => {
		if (keys.length !== rows.length) keys = fresh(rows.length);
	});
	let box: HTMLElement;

	const setIn = (values: Values, handle: string, next: unknown): Values => {
		const { [handle]: _, ...others } = values;
		// The order stays, so an undone edit is not a change.
		return isEmpty(next) ? others : { ...values, [handle]: next };
	};
	function setRows(next: Values[], nextKeys = keys) {
		keys = nextKeys;
		value = next.length > 0 ? next : undefined;
	}
	function startOf(fields: FieldDefinition[]): Values {
		const user = (page.data as { user?: { id: string } }).user?.id;
		const values = fields.map((one) => [
			one.handle,
			one.type === 'group'
				? startOf(one.fields)
				: startValue(one, { user, locale: library.locale }),
		]);
		return Object.fromEntries(values.filter(([, start]) => !isEmpty(start)));
	}
	async function add() {
		const index = rows.length;
		setRows([...rows, startOf(field.fields)], [...keys, ++last]);
		await tick();
		document
			.getElementById(`${control.id}-row-${index}`)
			?.querySelector<HTMLElement>('input, textarea, [contenteditable], button[id^="field-"]')
			?.focus();
	}
	const moved = <T,>(list: T[], index: number, by: 1 | -1) =>
		list.toSpliced(index, 1).toSpliced(index + by, 0, list[index]!);
	async function move(index: number, by: 1 | -1) {
		const to = index + by;
		setRows(moved(rows, index, by), moved(keys, index, by));
		await tick();
		// The focus follows the row, so the button can be pressed again.
		const atEnd = to === (by === 1 ? rows.length - 1 : 0);
		document.getElementById(`${control.id}-move-${to}-${atEnd ? -by : by}`)?.focus();
	}
	function remove(index: number) {
		setRows(rows.toSpliced(index, 1), keys.toSpliced(index, 1));
		// The pressed button is gone.
		box.focus();
	}
</script>

{#snippet inputs(
	values: Values,
	path: string,
	set: (next: Values) => void,
	saved: Values | undefined,
	from: Values | undefined,
)}
	{const shown = $derived(from ?? values)}
	{const states = $derived(statesOf(form, shown))}
	{const sections = $derived(
		field.sections
			.map((section) => ({
				...section,
				fields: field.fields.filter(
					(one) => sectionOf(form.tabs, one) === section.handle && !states.get(one.handle)?.hidden,
				),
			}))
			.filter((section) => section.fields.length > 0),
	)}
	<div class="@container flex flex-col gap-6">
		{#each sections as section (section.handle)}
			<div>
				{#if section.handle !== MAIN || field.sections.length > 1}
					<Caption tracked class="mb-3">
						{section.label}
					</Caption>
					{#if section.instructions}
						<p class="mb-3 text-muted-foreground">{section.instructions}</p>
					{/if}
				{/if}
				<div class="grid grid-cols-12 gap-x-4 gap-y-6">
					{#each section.fields as one (one.handle)}
						{const state = $derived(states.get(one.handle))}
						{const handle = $derived(`${path}.${one.handle}`)}
						<EntryField
							class={['col-span-12', spanOf(one)]}
							field={{ ...one, handle, required: state?.required ?? one.required }}
							bind:value={() => values[one.handle], (next) => set(setIn(values, one.handle, next))}
							origin={from?.[one.handle]}
							{originName}
							error={errors.find((error) => error.handle === handle)?.message}
							{errors}
							readonly={readonly || state?.readonly === true}
							library={{ ...library, saved: saved ? saved[one.handle] : values[one.handle] }}
							{...rest}
						/>
					{/each}
				</div>
			</div>
		{/each}
		{#if sections.length === 0}
			<p class="text-muted-foreground">There are no fields here yet.</p>
		{/if}
	</div>
{/snippet}

<div
	{...control}
	bind:this={box}
	role="group"
	aria-label={field.label}
	tabindex="-1"
	class="flex flex-col gap-3"
>
	{#if !isRepeater}
		<div class="border p-4">
			{@render inputs(
				isValues(value) ? value : {},
				field.handle,
				(next) => (value = isEmpty(next) ? undefined : next),
				isValues(library.saved) ? library.saved : {},
				isValues(inherited) ? inherited : undefined,
			)}
		</div>
	{:else if rows.length > 0}
		<ol class="flex flex-col gap-3">
			{#each rows as row, index (keys[index] ?? -index)}
				{const name = $derived(`row ${index + 1} of ${field.label}`)}
				<li class="border" id="{control.id}-row-{index}">
					<div class="flex min-h-10 items-center gap-1 border-b py-1 pr-1 pl-4">
						<Caption class="flex-1">Row {index + 1}</Caption>
						{#if !readonly}
							{#if mayMove && rows.length > 1}
								<Button
									variant="ghost"
									size="icon-sm"
									id="{control.id}-move-{index}--1"
									aria-label="Move {name} up"
									disabled={index === 0}
									onclick={() => move(index, -1)}
								>
									<ArrowUp aria-hidden="true" />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									id="{control.id}-move-{index}-1"
									aria-label="Move {name} down"
									disabled={index === rows.length - 1}
									onclick={() => move(index, 1)}
								>
									<ArrowDown aria-hidden="true" />
								</Button>
							{/if}
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label="Remove {name}"
								onclick={() => remove(index)}
							>
								<X aria-hidden="true" />
							</Button>
						{/if}
					</div>
					<div class="p-4">
						{@render inputs(
							row,
							`${field.handle}.${index}`,
							(next) => setRows(rows.with(index, next)),
							undefined,
							undefined,
						)}
					</div>
				</li>
			{/each}
		</ol>
	{:else if readonly}
		<p class="text-muted-foreground">Empty</p>
	{/if}
	{#if !readonly && (isRepeater || !isEmpty(inherited))}
		<div class="flex flex-wrap items-center gap-2">
			{#if isRepeater}
				<Button variant="outline" size="sm" disabled={rows.length >= atMost} onclick={add}>
					<Plus aria-hidden="true" />
					Add row
				</Button>
			{/if}
			{#if !isEmpty(inherited)}
				<Button
					variant="outline"
					size="sm"
					aria-label="Copy {originName} for {field.label}"
					onclick={() => {
						value = $state.snapshot(inherited);
						box.focus();
					}}
				>
					Copy {originName} to translate
				</Button>
			{/if}
			{#if isRepeater && (rows.length > 0 || originRows.length > 0)}
				<p class="text-xs text-muted-foreground">
					{rows.length > 0
						? count(rows.length, 'row')
						: `${originName} has ${count(originRows.length, 'row')}`}
				</p>
			{/if}
		</div>
	{/if}
</div>
