<script lang="ts">
	import { domainOf, hostOf, pathOf } from '../../sites.ts';
	import { showAddress } from '../format.ts';

	/** How a search engine can show a page. It decides by itself in the end. */
	interface Props {
		siteName: string;
		/** Undefined: the page has none yet. */
		address: string | undefined;
		title: string;
		description: string;
		isMobile?: boolean;
	}
	let { siteName, address, title, description, isMobile = false }: Props = $props();
	const path = $derived(
		[
			hostOf(domainOf(address ?? '') ?? location.host),
			...showAddress(pathOf(address ?? '')).split('/'),
		]
			.filter(Boolean)
			.join(' / '),
	);
</script>

<div
	role="group"
	aria-label="Search result"
	class={['flex flex-col gap-1 bg-secondary p-2 wrap-anywhere', isMobile && 'max-w-75']}
>
	<p class="font-medium">{siteName}</p>
	<p class="truncate text-xs">{path}</p>
	<p class="line-clamp-2 text-base font-semibold">{title}</p>
	{#if description}
		<p class="line-clamp-3">{description}</p>
	{:else}
		<p class="text-muted-foreground">
			No description. Search engines make one from the text of the page.
		</p>
	{/if}
</div>
