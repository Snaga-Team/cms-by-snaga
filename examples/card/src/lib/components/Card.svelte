<script lang="ts">
	import type { SiteImage, SiteLink } from '@snaga/cms/server';

	/** Described in `snaga.config.ts`. A draft can have empty fields. */
	interface Props {
		title?: string;
		text?: string;
		image?: SiteImage;
		/** Undefined also while its page is not on the site. */
		link?: SiteLink;
		level?: '2' | '3';
		styles: { root?: string; title?: string };
	}
	let { title, text, image, link, level = '2', styles }: Props = $props();
</script>

<article class={['card', styles.root]}>
	{#if image}<img {...image} sizes="(min-width: 46rem) 22rem, 100vw" loading="lazy" />{/if}
	<svelte:element this={`h${level}`} class={['title', styles.title]}>
		{#if link}<a href={link.href} target={link.target} rel={link.rel}>{title}</a>{:else}{title}{/if}
	</svelte:element>
	{#if text}<p>{text}</p>{/if}
</article>

<style>
	.card {
		position: relative;
		display: grid;
		align-content: start;
		gap: calc(var(--snaga-gap) / 2);
		padding: var(--snaga-gap);
		border: 1px solid var(--snaga-ink);
	}
	.title,
	p {
		margin: 0;
	}
	a {
		color: inherit;
	}
	/* The whole card is pressed, and a screen reader still reads only the title as the link. */
	a::after {
		content: '';
		position: absolute;
		inset: 0;
	}
	a:focus-visible {
		outline: none;
	}
	.card:has(a:focus-visible) {
		outline: 2px solid var(--snaga-ink);
		outline-offset: 2px;
	}
	img {
		display: block;
		width: 100%;
		height: auto;
	}
</style>
