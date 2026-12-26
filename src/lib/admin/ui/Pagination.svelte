<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Button from './Button.svelte';

	let { page, pages, href }: { page: number; pages: number; href: (page: number) => string } =
		$props();

	/** First, last and the neighbours of the current page. 0 stands for a gap. */
	const shown = $derived.by(() => {
		const near = Array.from({ length: pages }, (_, index) => index + 1).filter(
			(n) => n === 1 || n === pages || Math.abs(n - page) <= 1,
		);
		return near.flatMap((n, index) => (index > 0 && n - near[index - 1]! > 1 ? [0, n] : [n]));
	});
</script>

{#snippet step(target: number, label: 'Previous' | 'Next', off: boolean)}
	<Button
		variant="ghost"
		href={off ? undefined : href(target)}
		disabled={off}
		data-sveltekit-reset="false"
	>
		{#if label === 'Previous'}<ChevronLeft aria-hidden="true" />{/if}
		{label}
		{#if label === 'Next'}<ChevronRight aria-hidden="true" />{/if}
	</Button>
{/snippet}

<nav aria-label="Pages" class="flex items-center gap-1">
	{@render step(page - 1, 'Previous', page <= 1)}
	{#each shown as n, index (index)}
		{#if n === 0}
			<span class="px-2 text-muted-foreground" aria-hidden="true">…</span>
		{:else}
			<Button
				variant={n === page ? 'outline' : 'ghost'}
				size="icon"
				href={href(n)}
				aria-label="Page {n}"
				aria-current={n === page ? 'page' : undefined}
				data-sveltekit-reset="false"
			>
				{n}
			</Button>
		{/if}
	{/each}
	{@render step(page + 1, 'Next', page >= pages)}
</nav>
