<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { Dialog } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import { insideClass, overlayClass, panelClass } from './overlay.ts';
	import Corners from './Corners.svelte';

	interface Props {
		open: boolean;
		title: string;
		description?: string;
		class?: string;
		/** Id of the control that gets the focus. Otherwise the one with `data-autofocus`. */
		focus?: string | undefined;
		/** It stands in this element, and what is around stays in use. Otherwise it is over the window. */
		inside?: HTMLElement | undefined;
		/** Called after the dialog closed and focus went back to where it was. */
		onCloseAutoFocus?: (event: Event) => void;
		children: Snippet;
		footer: Snippet;
	}

	let {
		open = $bindable(),
		title,
		description,
		class: className = 'max-w-120',
		focus,
		inside,
		onCloseAutoFocus,
		children,
		footer,
	}: Props = $props();

	let content = $state<HTMLElement | null>(null);
	// Bits UI says it of every dialog, and then a screen reader would not go outside.
	$effect(() => {
		if (inside) content?.removeAttribute('aria-modal');
	});
	/** Otherwise the focus goes to the close button. */
	function onOpenAutoFocus(event: Event) {
		const first = content?.querySelector<HTMLElement>(
			focus ? `#${CSS.escape(focus)}` : '[data-autofocus]',
		);
		if (!first) return;
		event.preventDefault();
		first.focus();
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Portal {...inside ? { to: inside } : {}}>
		{#if !inside}<Dialog.Overlay class={overlayClass} />{/if}
		<Dialog.Content
			bind:ref={content}
			class={inside ? insideClass : [panelClass, className]}
			{...inside
				? {
						trapFocus: false,
						preventScroll: false,
						interactOutsideBehavior: 'ignore',
					}
				: {}}
			{onOpenAutoFocus}
			{onCloseAutoFocus}
		>
			<div class="flex items-start justify-between gap-4 px-4 pt-4">
				<Dialog.Title class="text-base font-semibold">{title}</Dialog.Title>
				<Dialog.Close
					aria-label="Close"
					class="-mt-1 -mr-1 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center hover:bg-muted"
				>
					<X class="size-4" aria-hidden="true" />
				</Dialog.Close>
			</div>
			{#if description}
				<Dialog.Description class="px-4 pt-1 text-muted-foreground">
					{description}
				</Dialog.Description>
			{/if}
			<div class="min-h-0 overflow-y-auto p-4">{@render children()}</div>
			<div class="flex flex-wrap justify-end gap-2 border-t bg-secondary p-4">
				{@render footer()}
			</div>
			<Corners />
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
