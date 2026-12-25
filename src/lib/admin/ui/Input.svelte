<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	let {
		value = $bindable(),
		ref = $bindable(null),
		class: className,
		...rest
	}: HTMLInputAttributes & { ref?: HTMLInputElement | null } = $props();
</script>

<input bind:this={ref} bind:value class={['control h-8 px-1.5', className]} {...rest} />
