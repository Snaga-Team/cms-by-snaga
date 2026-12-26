<script lang="ts">
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import DropdownMenu from './DropdownMenu.svelte';

	interface Props {
		/** Accessible name of the "⋮" button. */
		label: string;
		/** `outline` beside the other actions of a header. */
		variant?: 'ghost' | 'outline';
		size?: 'icon' | 'icon-sm';
		class?: string;
		id?: string;
		/** Of the opened menu. */
		contentClass?: string;
		/** `MenuItem` and `MenuSeparator`. */
		children: Snippet;
	}

	let {
		label,
		variant = 'ghost',
		size = 'icon',
		class: className,
		id,
		contentClass,
		children,
	}: Props = $props();
</script>

<DropdownMenu class={contentClass ?? ''}>
	{#snippet trigger(props)}
		<Button {...props} {id} {variant} {size} class={className} aria-label={label}>
			<EllipsisVertical aria-hidden="true" />
		</Button>
	{/snippet}
	{@render children()}
</DropdownMenu>
