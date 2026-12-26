<script lang="ts">
	import type { SiteImage } from '@snaga/cms/server';
	import type { Snippet } from 'svelte';

	/** Described in `snaga.config.ts`. A draft can have empty fields, so all of them are optional. */
	interface Props {
		title?: string;
		text?: string;
		/** `max: 1` in the config makes it one picture, not a list. */
		image?: SiteImage;
		slot: Snippet<[string]>;
		/** Names of the slots that have something. */
		slots: string[];
		/** Classes with the styles that people gave to the parts in the editor. */
		styles: { root?: string; title?: string };
	}
	let { title, text, image, slot, slots, styles }: Props = $props();
</script>

<section class={['hero', styles.root]}>
	<h1 class={styles.title}>{title}</h1>
	{#if text}<p>{text}</p>{/if}
	{#if slots.includes('actions')}
		<div class="actions">{@render slot('actions')}</div>
	{/if}
	{#if image}
		<!-- The first picture on the page: the browser must not wait with it. -->
		<img {...image} sizes="(min-width: 46rem) 44rem, 100vw" fetchpriority="high" />
	{/if}
</section>

<style>
	.hero {
		display: grid;
		gap: var(--snaga-gap);
	}
	h1,
	p {
		margin: 0;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--snaga-gap);
	}
	img {
		display: block;
		width: 100%;
		height: auto;
	}
</style>
