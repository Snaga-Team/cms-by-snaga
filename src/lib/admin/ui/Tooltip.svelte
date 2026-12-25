<script lang="ts">
	import { Tooltip } from 'bits-ui';
	import type { Snippet } from 'svelte';

	interface Props {
		text: string;
		side?: 'top' | 'right' | 'bottom' | 'left';
		disabled?: boolean;
		/** Spread the props on the element that the tooltip describes. */
		children: Snippet<[Record<string, unknown>]>;
	}

	let { text, side = 'top', disabled = false, children }: Props = $props();
</script>

<!-- Needs `Tooltip.Provider` from bits-ui above it: see Shell. -->
<Tooltip.Root {disabled}>
	<Tooltip.Trigger>
		{#snippet child({ props })}{@render children(props)}{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Portal>
		<Tooltip.Content
			{side}
			sideOffset={6}
			class="z-50 bg-foreground px-2 py-1 text-xs font-medium text-foreground-contrast"
		>
			{text}
		</Tooltip.Content>
	</Tooltip.Portal>
</Tooltip.Root>
