<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children, class: className }: { children: Snippet; class?: string } = $props();
</script>

<span
	class={[
		'inline-flex h-5.5 w-fit items-center gap-2 border bg-background px-2 text-xs font-medium whitespace-nowrap',
		className,
	]}
>
	{@render children()}
</span>
