<script lang="ts">
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { Popover } from 'bits-ui';
	import type { StyleProperty } from '../../style-properties.ts';
	import type { Design } from './design.svelte.ts';
	import Button from '../ui/Button.svelte';
	import SourceList from './SourceList.svelte';

	/** Name of a property. It opens the list of places that the value comes from. */
	interface Props {
		design: Design;
		label: string;
		properties: readonly StyleProperty[];
		isOwn: boolean;
		/** Stands above its control and has the button that resets it. */
		isAbove?: boolean;
		seen?: string;
	}
	let { design, label, properties, isOwn, isAbove = false, seen = '' }: Props = $props();
	let open = $state(false);
	const reset = () => design.put(properties, null);
</script>

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<button
				{...props}
				type="button"
				aria-label={isOwn ? `${label}, changed here` : label}
				title="Where the value comes from"
				class={[
					'cursor-pointer text-left hover:text-foreground',
					isAbove ? 'min-w-0 truncate text-xs' : 'min-h-8 w-22 shrink-0',
					isOwn ? 'text-brand-secondary' : 'text-muted-foreground',
				]}
			>
				{label}
			</button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			side="left"
			align="start"
			sideOffset={12}
			aria-label="Sources of {label}"
			class="z-50 w-72 border bg-popover p-4 text-popover-foreground outline-none"
		>
			<h4 class="mb-3 font-semibold">{label}{seen && ` · ${seen}`}</h4>
			<SourceList
				{design}
				{properties}
				{isOwn}
				onreset={() => {
					open = false;
					reset();
				}}
			/>
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
{#if isAbove && isOwn && !design.readonly}
	<Button
		variant="ghost"
		size="icon-sm"
		class="size-5! text-brand-secondary [&_svg]:size-3!"
		aria-label="Reset {label}"
		title="Reset"
		onclick={reset}
	>
		<RotateCcw aria-hidden="true" />
	</Button>
{/if}
