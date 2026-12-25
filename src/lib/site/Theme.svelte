<script lang="ts">
	import type { SiteTheme } from './composition.ts';

	/** Gives the CSS of the site the variables of the theme. Stands once, in the outer layout. */
	let { value }: { value: SiteTheme } = $props();
</script>

<svelte:head>
	{#if value.css}{@html `<style>${value.css}</style>`}{/if}
</svelte:head>
