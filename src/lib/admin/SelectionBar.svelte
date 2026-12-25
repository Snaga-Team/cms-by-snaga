<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './ui/Button.svelte';
	import Caption from './ui/Caption.svelte';

	/** Replaces the search and the filters while something is selected. */
	interface Props {
		count: number;
		mayPublish: boolean;
		mayDelete: boolean;
		onaction: (action: 'publish' | 'unpublish' | 'delete') => void;
		onclear: () => void;
		children?: Snippet;
	}
	let { count, mayPublish, mayDelete, onaction, onclear, children }: Props = $props();
</script>

<div class="mb-4 flex min-h-8 flex-wrap items-center gap-2">
	<Caption tone="inherit" class="mr-3 font-medium" role="status">{count} selected</Caption>
	{#if mayPublish}
		<Button variant="outline" onclick={() => onaction('publish')}>Publish</Button>
		<Button variant="outline" onclick={() => onaction('unpublish')}>Unpublish</Button>
	{/if}
	{#if mayDelete}
		<Button variant="destructive" onclick={() => onaction('delete')}>Delete</Button>
	{/if}
	<Button variant="ghost" onclick={onclear}>Clear selection</Button>
	{@render children?.()}
</div>
