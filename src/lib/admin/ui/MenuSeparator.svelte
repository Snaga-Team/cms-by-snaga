<script lang="ts">
	import { DropdownMenu } from 'bits-ui';

	/** `flush` stops at the padding of the menu instead of running to its edges. */
	let { flush = false }: { flush?: boolean } = $props();
</script>

<DropdownMenu.Separator class={['my-1 h-px bg-border', !flush && '-mx-1']} />
