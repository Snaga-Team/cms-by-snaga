<script lang="ts">
	import type { HTMLTextareaAttributes } from 'svelte/elements';

	let {
		value = $bindable(),
		class: className,
		...rest
	}: HTMLTextareaAttributes & { value?: string } = $props();
</script>

<!-- `field-sizing` grows the box with the text. -->
<textarea
	bind:value
	class={['control field-sizing-content min-h-20 resize-y px-1.5 py-1.5', className]}
	{...rest}></textarea>
