<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	/** The heading of a part that folds: a row to press with a chevron at its end. */
	type Props = HTMLButtonAttributes & { open: boolean };

	let { open, children, ...rest }: Props = $props();
</script>

<button
	type="button"
	class="flex h-11 w-full cursor-pointer items-center gap-2 text-left font-medium"
	aria-expanded={open}
	{...rest}
>
	{@render children?.()}
	<ChevronDown class={['ml-auto size-4', open && 'rotate-180']} aria-hidden="true" />
</button>
