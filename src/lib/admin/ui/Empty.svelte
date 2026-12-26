<script lang="ts">
	import FolderSearch from '@lucide/svelte/icons/folder-search';
	import type { Snippet } from 'svelte';

	let { title, text, children }: { title: string; text: string; children?: Snippet } = $props();
</script>

<div class="flex flex-col items-center px-6 py-10 text-center">
	<div class="mb-3 flex size-8 items-center justify-center bg-secondary">
		<FolderSearch class="size-4" aria-hidden="true" />
	</div>
	<p class="text-base font-medium">{title}</p>
	<p class="mt-1 mb-4 text-muted-foreground">{text}</p>
	{@render children?.()}
</div>
