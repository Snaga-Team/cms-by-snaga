<script lang="ts" module>
	/** For `DropdownMenu.Item` and `DropdownMenu.CheckboxItem` of bits-ui. */
	export const menuItemClass =
		'flex cursor-pointer items-center gap-2 px-1.5 py-1 outline-none data-highlighted:bg-accent data-disabled:pointer-events-none data-disabled:opacity-50';
</script>

<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';

	interface Props {
		/** Spread the props on the button that opens the menu. */
		trigger: Snippet<[Record<string, unknown>]>;
		class?: string;
		sideOffset?: number;
		/** The focus is about to go back to the button. */
		onCloseAutoFocus?: (event: Event) => void;
		children: Snippet;
	}

	let { trigger, class: className, sideOffset = 4, onCloseAutoFocus, children }: Props = $props();
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}{@render trigger(props)}{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			align="end"
			{sideOffset}
			{onCloseAutoFocus}
			class={[
				'z-50 min-w-40 border bg-popover p-1 text-popover-foreground outline-none',
				className,
			]}
		>
			{@render children()}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
