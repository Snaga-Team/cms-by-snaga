<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { Popover } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';

	/** A panel with a heading that opens from a button of the editor. */
	interface Props {
		open?: boolean;
		title?: string;
		/** The panel has a button that closes it. */
		hasClose?: boolean;
		/** In place of `title`. Its text has the given id: the panel is named by it. */
		heading?: Snippet<[id: string]>;
		trigger: Snippet<[props: Record<string, unknown>]>;
		align?: 'start' | 'center' | 'end';
		content?: HTMLElement | null;
		onOpenChange?: (open: boolean) => void;
		onCloseAutoFocus?: (event: Event) => void;
		children: Snippet;
	}
	let {
		open = $bindable(false),
		title,
		hasClose = false,
		heading,
		trigger,
		align,
		content = $bindable(null),
		onOpenChange,
		onCloseAutoFocus,
		children,
	}: Props = $props();
	const id = $props.id();
</script>

<Popover.Root bind:open {onOpenChange}>
	<Popover.Trigger>
		{#snippet child({ props })}{@render trigger(props)}{/snippet}
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			bind:ref={content}
			{align}
			sideOffset={4}
			aria-labelledby="{id}-title"
			class="z-50 w-80 border bg-popover text-popover-foreground outline-none"
			{onCloseAutoFocus}
		>
			{#if heading}{@render heading(`${id}-title`)}{:else}
				<div class="flex items-center justify-between border-b p-4">
					<h2 id="{id}-title" class="text-base font-semibold">{title}</h2>
					{#if hasClose}
						<Popover.Close>
							{#snippet child({ props })}
								<Button {...props} variant="ghost" size="icon-sm" aria-label="Close">
									<X aria-hidden="true" />
								</Button>
							{/snippet}
						</Popover.Close>
					{/if}
				</div>
			{/if}
			{@render children()}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
