<script lang="ts">
	import type { AffectedPage } from '../../server/globals/global-impact-types.ts';
	import Caption from './Caption.svelte';

	/** Every live page that a change touches. A long list scrolls. */
	let { pages }: { pages: AffectedPage[] } = $props();
	const locales = $derived([...new Set(pages.map(({ locale }) => locale))]);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex: a list that scrolls has to scroll from the keyboard -->
<div class="max-h-48 overflow-y-auto" role="group" aria-label="Live pages" tabindex="0">
	<dl class="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-y-2">
		{#each locales as locale (locale)}
			<Caption as="dt" class="leading-5">{locale}</Caption>
			<dd class="wrap-anywhere">
				{pages
					.filter((page) => page.locale === locale)
					.map(({ title }) => title)
					.join(' · ')}
			</dd>
		{/each}
	</dl>
</div>
