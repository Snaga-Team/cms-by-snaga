<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<kbd
	class="inline-flex h-5 shrink-0 items-center bg-muted px-1.25 font-mono text-xs font-medium text-muted-foreground [&_svg]:size-3.5"
>
	{@render children()}
</kbd>
