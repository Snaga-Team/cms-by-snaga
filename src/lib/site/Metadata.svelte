<script lang="ts">
	import { jsonLdScript } from '../json-ld.ts';
	import type { SiteMetadata } from '../server/seo/seo.ts';

	/** The part of `<head>` that people edit in the CMS. Put it on every page. */
	let { value }: { value: SiteMetadata } = $props();
	const { social, x } = $derived(value);
</script>

<svelte:head>
	<title>{value.title}</title>
	{#if value.description}<meta name="description" content={value.description} />{/if}
	<meta name="robots" content={value.robots} />
	{#if value.canonical}
		<link rel="canonical" href={value.canonical} />
		<meta property="og:url" content={value.canonical} />
	{/if}
	{#each value.alternates as { locale, href } (locale)}
		<link rel="alternate" hreflang={locale} {href} />
	{/each}
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content={value.siteName} />
	<meta property="og:title" content={social.title} />
	{#if social.description}<meta property="og:description" content={social.description} />{/if}
	{#if social.image}
		<meta property="og:image" content={social.image.src} />
		<meta property="og:image:type" content="image/jpeg" />
		<meta property="og:image:width" content={String(social.image.width)} />
		<meta property="og:image:height" content={String(social.image.height)} />
		{#if social.image.alt}<meta property="og:image:alt" content={social.image.alt} />{/if}
	{/if}
	<!-- X takes from Open Graph what is not here. -->
	<meta name="twitter:card" content={x.card} />
	{#if x.account}<meta name="twitter:site" content={x.account} />{/if}
	{#if x.title !== social.title}<meta name="twitter:title" content={x.title} />{/if}
	{#if x.description && x.description !== social.description}
		<meta name="twitter:description" content={x.description} />
	{/if}
	{#if x.image && x.image.src !== social.image?.src}
		<meta name="twitter:image" content={x.image.src} />
		{#if x.image.alt}<meta name="twitter:image:alt" content={x.image.alt} />{/if}
	{/if}
	{#if value.icon}<link rel="icon" href={value.icon} />{/if}
	{#each value.verification as { name, content }, index (index)}
		<meta {name} {content} />
	{/each}
	{#each value.schemas as schema, index (index)}
		{@html jsonLdScript(schema)}
	{/each}
</svelte:head>
