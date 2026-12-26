<script lang="ts">
	import type { StyleProperty } from '../../style-properties.ts';
	import { iconOf, sampleOf } from './style-icons.ts';

	/** Options next to each other. The one that has a value here goes back when it is pressed again. */
	interface Props {
		label: string;
		property: StyleProperty;
		options: readonly { value: string; label: string }[];
		/** What is seen. */
		value: string;
		isOwn: boolean;
		readonly: boolean;
		/** The elements stand under each other, so the icons turn. */
		isColumn?: boolean;
		onset: (value: string | null) => void;
	}
	let {
		label,
		property,
		options,
		value,
		isOwn,
		readonly,
		isColumn = false,
		onset,
	}: Props = $props();
</script>

<div role="group" aria-label={label} class="flex min-w-0 flex-1 gap-0.5 bg-secondary p-0.5">
	{#each options as option (option.value)}
		{const Icon = $derived(iconOf(property, option.value, isColumn))}
		{const sample = $derived(sampleOf(property, option.value))}
		{const isPicture = $derived(Icon !== undefined || sample !== undefined)}
		<button
			type="button"
			aria-label={isPicture ? option.label : undefined}
			title={isPicture ? option.label : undefined}
			aria-pressed={value === option.value}
			disabled={readonly}
			class={[
				'flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center border border-transparent px-0.5 text-xs',
				'text-muted-foreground not-disabled:hover:text-foreground disabled:cursor-default',
				'aria-pressed:bg-background aria-pressed:font-medium aria-pressed:text-foreground',
				isOwn && 'aria-pressed:border-brand-secondary aria-pressed:text-brand-secondary',
			]}
			onclick={() => onset(isOwn && value === option.value ? null : option.value)}
		>
			{#if Icon}
				<Icon class="size-4 shrink-0" />
			{:else if sample}
				<span aria-hidden="true" style={sample.style}>{sample.text}</span>
			{:else}
				<span class="truncate">{option.label}</span>
			{/if}
		</button>
	{/each}
</div>
