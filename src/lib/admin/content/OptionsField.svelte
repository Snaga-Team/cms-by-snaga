<script lang="ts">
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import Button from '../ui/Button.svelte';
	import Checkbox from '../ui/Checkbox.svelte';

	/** All options on the screen: one of them or several. */
	interface Props {
		field: Extract<FieldDefinition, { type: 'radio' | 'checkboxes' }>;
		value: unknown;
		readonly: boolean;
		control: { id: string; 'aria-describedby': string | undefined; 'aria-invalid'?: true };
	}
	let { field, value = $bindable(), readonly, control }: Props = $props();

	const chosen = $derived(
		(Array.isArray(value) ? value : [value]).filter(
			(item): item is string => typeof item === 'string' && item !== '',
		),
	);
	const options = $derived([
		...field.options,
		// Still in the file, so the person can take it out.
		...chosen
			.filter((item) => !field.options.some((option) => option.value === item))
			.map((item) => ({ value: item, label: item })),
	]);
	const set = (next: string[]) => (value = next.length > 0 ? next : undefined);
	let group: HTMLElement;
</script>

<div
	bind:this={group}
	id={control.id}
	aria-describedby={control['aria-describedby']}
	role={field.type === 'radio' ? 'radiogroup' : 'group'}
	aria-label={field.label}
	aria-invalid={field.type === 'radio' ? control['aria-invalid'] : undefined}
	tabindex="-1"
	class="flex flex-wrap items-center gap-x-6 gap-y-2"
>
	{#each options as option (option.value)}
		<label class="flex min-h-6 cursor-pointer items-center gap-2">
			{#if field.type === 'radio'}
				<input
					type="radio"
					name={control.id}
					value={option.value}
					checked={chosen[0] === option.value}
					disabled={readonly}
					onchange={() => (value = option.value)}
					class="size-4 cursor-pointer appearance-none border border-input bg-background checked:border-3 checked:border-primary disabled:cursor-default disabled:opacity-50"
				/>
			{:else}
				<Checkbox
					checked={chosen.includes(option.value)}
					disabled={readonly}
					onCheckedChange={(on) =>
						set(on ? [...chosen, option.value] : chosen.filter((item) => item !== option.value))}
				/>
			{/if}
			{option.label}
		</label>
	{/each}
	{#if field.type === 'radio' && chosen.length > 0 && !field.required && !readonly}
		<Button
			variant="ghost"
			size="sm"
			aria-label="Clear {field.label}"
			onclick={() => {
				value = undefined;
				group.focus();
			}}
		>
			Clear
		</Button>
	{/if}
</div>
