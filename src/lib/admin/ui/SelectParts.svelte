<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Select } from 'bits-ui';

	/** The button and the list of `Select` and `MultiSelect`, inside their `Select.Root`. */
	interface Props {
		/** What is chosen. Empty: the placeholder is shown. */
		label: string;
		placeholder: string;
		items: readonly { value: string; label: string }[];
		class?: string | undefined;
		id?: string;
		'aria-label'?: string;
		'aria-describedby'?: string;
		'aria-invalid'?: true;
	}
	let { label, placeholder, items, class: className, ...trigger }: Props = $props();
</script>

<Select.Trigger
	{...trigger}
	class={[
		'control flex h-8 cursor-pointer items-center justify-between gap-2 px-3 text-left disabled:cursor-default',
		className,
	]}
>
	<span class={['truncate', !label && 'text-muted-foreground']}>{label || placeholder}</span>
	<ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
</Select.Trigger>
<Select.Portal>
	<Select.Content
		sideOffset={4}
		class="z-50 max-h-(--bits-select-content-available-height) min-w-(--bits-select-anchor-width) overflow-y-auto border bg-popover p-1 text-popover-foreground outline-none"
	>
		{#each items as option (option.value)}
			<Select.Item
				value={option.value}
				label={option.label}
				class="flex cursor-pointer items-center justify-between gap-4 px-2 py-1.5 outline-none data-highlighted:bg-accent"
			>
				{#snippet children({ selected })}
					{option.label}
					{#if selected}<Check class="size-4" aria-hidden="true" />{/if}
				{/snippet}
			</Select.Item>
		{/each}
	</Select.Content>
</Select.Portal>
