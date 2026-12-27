<script lang="ts">
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';

	/** Where people can learn about the CMS or get it. */
	let { href }: { href: string | undefined } = $props();
</script>

<!-- Its height is in `--strip`, which the screens leave free. -->
<aside
	data-demo
	aria-label="About this demo"
	class="flex h-(--strip) items-center justify-center gap-4 bg-info-subtle px-3 font-sans text-sm whitespace-nowrap text-info-subtle-foreground"
>
	<p class="truncate">
		<strong class="font-medium">Live demo</strong>
		<span class="max-sm:hidden">— look around, nothing is saved</span>
		<span class="sm:hidden">— nothing is saved</span>
	</p>
	{#if href}
		<a {href} class="flex shrink-0 items-center gap-1 font-medium underline underline-offset-2">
			Get Snaga CMS
			<ArrowUpRight class="size-4" aria-hidden="true" />
		</a>
	{/if}
</aside>
