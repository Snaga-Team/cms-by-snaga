<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Minus from '@lucide/svelte/icons/minus';
	import { Checkbox, type WithoutChildrenOrChild } from 'bits-ui';

	let {
		checked = $bindable(false),
		indeterminate = $bindable(false),
		class: className,
		...rest
	}: WithoutChildrenOrChild<Checkbox.RootProps> = $props();
</script>

<Checkbox.Root
	bind:checked
	bind:indeterminate
	class={[
		'inline-flex size-4 align-middle shrink-0 cursor-pointer items-center justify-center border border-input bg-background text-primary-foreground disabled:cursor-default disabled:opacity-50',
		'data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary',
		className,
	]}
	{...rest}
>
	{#snippet children({ checked, indeterminate })}
		{#if indeterminate}
			<Minus class="size-3" aria-hidden="true" />
		{:else if checked}
			<Check class="size-3" aria-hidden="true" />
		{/if}
	{/snippet}
</Checkbox.Root>
