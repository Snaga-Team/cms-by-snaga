<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import { infoOf, textFormats } from '../../field-types.ts';
	import type { Card } from './blueprint-edit.ts';
	import type { Builder } from './builder.svelte.ts';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';

	/** What a value has to be before it goes live. */
	let { builder, card }: { builder: Builder; card: Card } = $props();
	const field = $derived(card.field);
	const { type } = $derived(field);
	const readonly = $derived(!builder.mayEdit);
	const isSystem = $derived(builder.isSystem(card));

	const set = (name: string, value: unknown) => builder.patch(card.key, { [name]: value });
	const text = (name: string) => (field[name] === undefined ? '' : String(field[name]));
	const errorOf = (name: string) => builder.errorOf(field.handle, name);

	/** Labels of `min` and `max` by type, and the control for them. */
	const bounds = $derived.by((): { type: string; min: string; max: string } | undefined => {
		switch (type) {
			case 'number':
				return { type: 'number', min: 'Min', max: 'Max' };
			case 'date':
				return { type: 'date', min: 'Earliest', max: 'Latest' };
			case 'time':
				return { type: 'time', min: 'Earliest', max: 'Latest' };
			case 'datetime':
				return { type: 'datetime-local', min: 'Earliest', max: 'Latest' };
			case 'select':
				return field.multiple ? { type: 'number', min: 'Min items', max: 'Max items' } : undefined;
			case 'checkboxes':
			case 'assets':
			case 'entries':
			case 'taxonomy':
			case 'users':
			case 'forms':
				return { type: 'number', min: 'Min items', max: 'Max items' };
			default:
				return undefined;
		}
	});
	const formats = { email: 'Email', url: 'URL', phone: 'Phone' };
</script>

{#snippet input(name: string, label: string, kind = 'number', hint?: string)}
	<Field id="setting-{name}" {label} {hint} error={errorOf(name)}>
		{#snippet children(control)}
			<Input
				{...control}
				type={kind}
				step={kind === 'number' ? 'any' : undefined}
				bind:value={
					() => text(name), (next) => set(name, next === '' || next === null ? undefined : next)
				}
				{readonly}
				autocomplete="off"
			/>
		{/snippet}
	</Field>
{/snippet}
{#snippet flag(name: string, label: string, checked: boolean, note?: string)}
	<div>
		<div class="flex min-h-6 items-center justify-between gap-4">
			<label for="setting-{name}">{label}</label>
			<Switch
				id="setting-{name}"
				bind:checked={() => checked, (on) => set(name, on || undefined)}
				disabled={readonly}
				aria-describedby={note || errorOf(name) ? `setting-${name}-note` : undefined}
			/>
		</div>
		{#if errorOf(name) || note}
			<p
				id="setting-{name}-note"
				class={['mt-1', errorOf(name) ? 'text-danger-text' : 'text-muted-foreground']}
			>
				{errorOf(name) ?? note}
			</p>
		{/if}
	</div>
{/snippet}

{#if infoOf(type)?.hasValue === false}
	<p class="text-muted-foreground">It stores nothing, so there is nothing to check.</p>
{:else}
	<div class="flex flex-col gap-4">
		{#if isSystem}
			<div class="flex min-h-6 items-center justify-between gap-4">
				<span class="flex items-center gap-2">
					<Lock class="size-4 text-muted-foreground" aria-hidden="true" />
					Required
				</span>
				<span class="text-xs text-muted-foreground">Protected</span>
			</div>
		{:else}
			{@render flag(
				'required',
				'Required',
				field.required === true,
				'Checked when an entry is published. Drafts can wait, and live pages stay.',
			)}
		{/if}
		{#if type === 'text' || type === 'textarea'}
			<div class="grid grid-cols-2 gap-3">
				{@render input('min_length', 'Min length')}
				{@render input('max_length', 'Max length')}
			</div>
		{:else if type === 'rich_text'}
			{@render input('max_length', 'Max characters')}
		{/if}
		{#if type === 'text'}
			<Field id="setting-format" label="Format" error={errorOf('format')}>
				{#snippet children(control)}
					<Select
						{...control}
						value={text('format')}
						onchange={(next) => set('format', next || undefined)}
						options={textFormats.map((value) => ({ value, label: formats[value] }))}
						placeholder="Any text"
						emptyLabel="Any text"
						disabled={readonly}
					/>
				{/snippet}
			</Field>
			{@render input('pattern', 'Pattern', 'text', 'A regular expression for the whole text.')}
		{/if}
		{#if bounds}
			<div class="grid grid-cols-2 gap-3">
				{@render input('min', bounds.min, bounds.type)}
				{@render input('max', bounds.max, bounds.type)}
			</div>
		{/if}
		{#if type === 'number'}
			{@render flag('integer', 'Whole numbers only', field.integer === true)}
			{#if !field.integer}
				{@render input('precision', 'Precision', 'number', 'Digits after the point.')}
			{/if}
		{/if}
		{#if type === 'text' && builder.view.area === 'collections' && (!builder.view.isInside || field.unique)}
			{@render flag(
				'unique',
				'Unique',
				field.unique === true,
				builder.view.isInside
					? 'Only a field of the entry itself can be unique.'
					: 'No other live entry of the collection has the same value.',
			)}
		{/if}
		{@render input('error', 'Custom error', 'text', 'Shown instead of the usual message.')}
	</div>
{/if}
