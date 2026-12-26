<script lang="ts">
	import type { SiteImage } from '@snaga/cms/server';

	/** Described in `snaga.config.ts`. */
	interface Props {
		/** Without `max: 1` a field of type `assets` gives a list. A draft can have none. */
		images?: SiteImage[];
		styles: { root?: string; image?: string };
	}
	let { images = [], styles }: Props = $props();
</script>

<ul class={['gallery', styles.root]}>
	{#each images as image, index (index)}
		<li>
			<img {...image} class={styles.image} sizes="(min-width: 46rem) 14rem, 50vw" loading="lazy" />
		</li>
	{/each}
</ul>

<style>
	.gallery {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: var(--snaga-gap);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* `image.style` keeps the focus of the picture visible where the cell cuts it. */
	img {
		display: block;
		width: 100%;
		height: 100%;
		aspect-ratio: 1;
		object-fit: cover;
	}
</style>
