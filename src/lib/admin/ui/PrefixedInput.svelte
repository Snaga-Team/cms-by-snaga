<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import Input from './Input.svelte';

	/** An input with a fixed start, such as the part of an address before the slug. */
	let {
		prefix,
		value = $bindable(),
		...rest
	}: ComponentProps<typeof Input> & { prefix: string | undefined } = $props();
</script>

<div class="flex items-center">
	{#if prefix}
		<span
			title={prefix}
			class="h-8 max-w-2/3 shrink-0 truncate border border-r-0 border-input bg-secondary px-2 leading-7.5 text-muted-foreground"
		>
			{prefix}
		</span>
	{/if}
	<Input autocomplete="off" spellcheck={false} {...rest} bind:value />
</div>
