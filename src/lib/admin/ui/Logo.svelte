<script lang="ts">
	import { page } from '$app/state';
	import type { AdminData } from '../../server/handle.ts';
	import Caption from './Caption.svelte';

	interface Props {
		/** Address of another picture, or null for the logo of Snaga. Without it the saved one. */
		src?: string | null | undefined;
	}
	let { src }: Props = $props();
	const data = $derived(page.data as AdminData);
	const shown = $derived(src === undefined ? data.logo : src);
</script>

{#if shown}
	<img src={shown} alt={data.siteName} class="inline-block h-7 max-w-40 object-contain" />
{:else}
	<span class="inline-flex items-baseline gap-2">
		<span class="font-display text-xl font-semibold tracking-[-0.04em]">Snaga</span>
		<Caption verbatim as="span">CMS</Caption>
	</span>
{/if}
