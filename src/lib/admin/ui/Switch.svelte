<script lang="ts">
	import { Switch, type WithoutChildrenOrChild } from 'bits-ui';

	let {
		checked = $bindable(false),
		class: className,
		...rest
	}: WithoutChildrenOrChild<Switch.RootProps> = $props();
</script>

<Switch.Root
	bind:checked
	class={[
		'inline-flex h-5 w-9 shrink-0 cursor-pointer items-center border border-border bg-muted p-0.5 disabled:cursor-default disabled:opacity-50',
		'data-[state=checked]:border-primary data-[state=checked]:bg-primary',
		className,
	]}
	{...rest}
>
	<Switch.Thumb
		class="block size-3.5 bg-muted-foreground transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground motion-reduce:transition-none"
	/>
</Switch.Root>
