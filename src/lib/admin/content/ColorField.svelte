<script lang="ts">
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import Button from '../ui/Button.svelte';
	import Input from '../ui/Input.svelte';

	interface Props {
		field: Extract<FieldDefinition, { type: 'color' }>;
		value: unknown;
		placeholder: string | undefined;
		readonly: boolean;
		control: { id: string; 'aria-describedby': string | undefined; 'aria-invalid'?: true };
	}
	let { field, value = $bindable(), placeholder, readonly, control }: Props = $props();

	const text = $derived(typeof value === 'string' ? value : '');
	const isColor = $derived(/^#[0-9a-f]{6}$/i.test(text));
	const palette = $derived(field.palette ?? []);
	const custom = $derived(field.custom !== false);
	let group = $state<HTMLElement>();
</script>

<div class="flex flex-col gap-3">
	{#if palette.length > 0}
		<div
			bind:this={group}
			id={custom ? undefined : control.id}
			aria-describedby={custom ? undefined : control['aria-describedby']}
			role="group"
			aria-label="{field.label}, palette"
			tabindex="-1"
			class="flex flex-wrap gap-2"
		>
			{#each palette as color (color.value)}
				<button
					type="button"
					aria-pressed={text.toLowerCase() === color.value.toLowerCase()}
					disabled={readonly}
					onclick={() => (value = color.value)}
					class="flex min-h-8 cursor-pointer items-center gap-2 border px-2 hover:bg-muted disabled:cursor-default disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-accent"
				>
					<span class="size-4 border" style:background-color={color.value} aria-hidden="true"
					></span>
					{color.label}
				</button>
			{/each}
			{#if !custom && text && !readonly && !field.required}
				<Button
					variant="ghost"
					aria-label="Clear {field.label}"
					onclick={() => {
						value = undefined;
						group?.focus();
					}}
				>
					Clear
				</Button>
			{/if}
		</div>
	{/if}
	{#if custom}
		<div class="flex">
			<input
				type="color"
				aria-label="{field.label}, picker"
				value={isColor ? text : '#000000'}
				disabled={readonly}
				oninput={(event) => (value = event.currentTarget.value)}
				class="h-10 w-12 shrink-0 cursor-pointer border border-r-0 border-input bg-background p-1 disabled:cursor-default"
			/>
			<Input
				{...control}
				class="h-10 font-mono"
				bind:value={() => text, (next) => (value = next)}
				placeholder={placeholder || '#c0471a'}
				{readonly}
				autocomplete="off"
				spellcheck={false}
			/>
		</div>
	{/if}
</div>
