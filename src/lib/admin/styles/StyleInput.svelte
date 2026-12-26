<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { Snippet } from 'svelte';
	import type { Control, StyleProperty } from '../../style-properties.ts';
	import { readTyped, stepped } from './style-values.ts';
	import Button from '../ui/Button.svelte';
	import DropdownMenu from '../ui/DropdownMenu.svelte';
	import Input from '../ui/Input.svelte';
	import MenuItem from '../ui/MenuItem.svelte';

	/** A value of CSS. It counts when the person is done, and a wrong one stays only here. */
	interface Props {
		property: StyleProperty;
		label: string;
		control: Control;
		/** What the element has here. */
		value: string;
		/** What is seen without it. */
		placeholder: string;
		/** Where the arrow keys start when there is no value yet. */
		start: string;
		isOwn: boolean;
		readonly: boolean;
		/** Stands in the field, on the right. */
		action?: Snippet | undefined;
		/** Common values, in a list on the right. */
		presets?: readonly string[] | undefined;
		autofocus?: boolean;
		onset: (value: string | null) => void;
	}
	let {
		property,
		label,
		control,
		value,
		placeholder,
		start,
		isOwn,
		readonly,
		action,
		presets,
		autofocus = false,
		onset,
	}: Props = $props();
	const id = $props.id();
	const hasPresets = $derived(!!presets && !readonly);
	let field = $state<HTMLInputElement | null>(null);
	$effect(() => {
		if (autofocus) field?.select();
	});

	/** Undefined: nothing is typed. */
	let typed = $state<string>();
	let isWrong = $state(false);
	function finish() {
		if (typed === undefined) return;
		const text = typed.trim();
		const next = text === '' ? null : readTyped(property, text, control);
		isWrong = next === undefined;
		if (next === undefined) return;
		typed = undefined;
		if (next !== (value || null)) onset(next);
	}
	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') finish();
		else if (event.key === 'Escape' && typed !== undefined) {
			event.stopPropagation();
			typed = undefined;
			isWrong = false;
		} else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			const by = (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1);
			const next = stepped(typed ?? (value || start), by);
			if (readonly || next === undefined) return;
			event.preventDefault();
			typed = next;
			isWrong = false;
		}
	}
</script>

<div class="relative min-w-0 flex-1">
	<Input
		bind:ref={field}
		aria-label={label}
		aria-describedby={isWrong ? `${id}-error` : undefined}
		aria-invalid={isWrong ? true : undefined}
		class={[
			isOwn && !isWrong && 'border-brand-secondary!',
			(action || hasPresets) && (action && hasPresets ? 'pr-13!' : 'pr-7!'),
			'text-ellipsis',
			'read-only:cursor-default',
		]}
		bind:value={() => typed ?? value, (next) => ((typed = String(next)), (isWrong = false))}
		{placeholder}
		{readonly}
		data-form-history={typed === undefined ? '' : undefined}
		autocomplete="off"
		spellcheck={false}
		onblur={finish}
		{onkeydown}
	/>
	{#if action || hasPresets}
		<div class="absolute top-0.5 right-0.5 flex text-muted-foreground">
			{@render action?.()}
			{#if hasPresets}
				<DropdownMenu class="min-w-28!">
					{#snippet trigger(props)}
						<Button
							{...props}
							variant="ghost"
							size="icon-sm"
							class="w-6!"
							aria-label="{label}, common values"
						>
							<ChevronDown aria-hidden="true" />
						</Button>
					{/snippet}
					{#each presets! as preset (preset)}
						<MenuItem
							onSelect={() => {
								typed = undefined;
								isWrong = false;
								onset(preset);
							}}
						>
							{preset}
						</MenuItem>
					{/each}
				</DropdownMenu>
			{/if}
		</div>
	{/if}
	{#if isWrong}
		<p id="{id}-error" role="alert" class="mt-1 text-xs text-danger-text">
			This is not a value of CSS for it. The page keeps the last one.
		</p>
	{/if}
</div>
