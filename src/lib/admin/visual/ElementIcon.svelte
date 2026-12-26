<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { svgPicture } from '../../svg.ts';
	import type { ElementLook } from './elements.ts';

	/** The icon of an element. One of the site is a mask, so it takes the color of the text. */
	let { look, class: className }: { look: ElementLook; class?: ClassValue } = $props();
	const Icon = $derived(look.icon);
</script>

{#if look.svg}
	<span
		data-icon="own"
		class={['inline-block shrink-0 bg-current', className]}
		style:mask={`url("${svgPicture(look.svg)}") center / contain no-repeat`}
		aria-hidden="true"
	></span>
{:else}
	<Icon class={className} aria-hidden="true" />
{/if}
