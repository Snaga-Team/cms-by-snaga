<script lang="ts">
	import type { SiteLink } from '@snaga/cms/server';
	import { page } from '$app/state';

	/** Described in `snaga.config.ts`. An entry can have empty fields. */
	interface Props {
		title?: string;
		link?: SiteLink;
		/** `2026-12-26`, as in the file. */
		date?: string;
		text?: string;
		styles: { root?: string; title?: string };
	}
	let { title, link, date, text, styles }: Props = $props();

	/** In UTC, because the date has no time: in another zone it could become the day before. */
	const format = $derived(
		new Intl.DateTimeFormat(page.data.locale, { dateStyle: 'long', timeZone: 'UTC' }),
	);
</script>

<article class={styles.root}>
	<h2 class={styles.title}>
		{#if link}<a href={link.href}>{title}</a>{:else}{title}{/if}
	</h2>
	{#if date}<p><time datetime={date}>{format.format(new Date(date))}</time></p>{/if}
	{#if text}<p>{text}</p>{/if}
</article>

<style>
	h2,
	p {
		margin: 0;
	}
	a {
		color: inherit;
	}
</style>
