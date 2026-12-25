<script lang="ts">
	import type { HTMLLabelAttributes } from 'svelte/elements';

	let { class: className, children, ...rest }: HTMLLabelAttributes = $props();
</script>

<label class={['w-fit font-medium', className]} {...rest}>{@render children?.()}</label>
