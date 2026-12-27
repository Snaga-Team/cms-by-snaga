<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import Card from '../ui/Card.svelte';

	/** The column beside the canvas of a builder. It stays in sight and scrolls on its own. */
	let { children, ...rest }: Omit<ComponentProps<typeof Card>, 'as' | 'class'> = $props();
</script>

<Card
	{...rest}
	as="aside"
	class="sticky top-0 max-h-[calc(var(--screen)-7rem)] w-95 shrink-0 overflow-y-auto max-sm:w-full"
>
	{@render children?.()}
</Card>
