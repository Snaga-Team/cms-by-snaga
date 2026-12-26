<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { Snippet } from 'svelte';
	import Button from './ui/Button.svelte';

	/** The first cell of a row in a tree: lines of the levels, and the button that closes a branch. */
	interface Props {
		depth: number;
		nested: boolean;
		isOpen: boolean;
		/** Of the button. */
		label: string;
		disabled: boolean;
		ontoggle: () => void;
		/** In place of the button when there is nothing inside. */
		icon?: Snippet;
		children: Snippet;
	}
	let { depth, nested, isOpen, label, disabled, ontoggle, icon, children }: Props = $props();
</script>

{#each { length: depth } as _, level (level)}
	<span
		class="absolute inset-y-0 w-px bg-border"
		style:left="calc({level} * var(--level) + 1rem)"
		aria-hidden="true"
	></span>
{/each}
<div class="flex items-center gap-1" style:padding-left="calc({depth} * var(--level))">
	{#if nested}
		<Button
			variant="ghost"
			size="icon"
			class="relative z-1 -ml-2 size-6! shrink-0"
			aria-expanded={isOpen}
			aria-label={label}
			{disabled}
			onclick={ontoggle}
		>
			{#if isOpen}<ChevronDown aria-hidden="true" />{:else}<ChevronRight aria-hidden="true" />{/if}
		</Button>
	{:else}
		<span class="-ml-2 flex size-6 shrink-0 items-center justify-center">{@render icon?.()}</span>
	{/if}
	{@render children()}
</div>
