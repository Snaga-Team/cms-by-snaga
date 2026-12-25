<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import { coverClass } from './RowLink.svelte';

	/** A button that covers its whole row, the same way as `RowLink`. */
	type Props = Omit<HTMLButtonAttributes, 'type'> & { outset?: boolean };

	let { outset = false, class: className, children, ...rest }: Props = $props();
</script>

<button type="button" {...rest} class={['cursor-pointer', className, coverClass(outset)]}>
	{@render children?.()}
</button>
