<script lang="ts">
	import type { SiteLink } from '@snaga/cms/server';
	import type { Snippet } from 'svelte';

	/** Replaces the look of the built-in element, so it gets the values of that one. */
	interface Props {
		label?: string;
		/** Undefined while the page that it leads to is not on the site. */
		link?: SiteLink;
		variant?: 'primary' | 'secondary';
		slot: Snippet<[string]>;
		slots: string[];
		styles: { root?: string; label?: string };
	}
	let { label, link, variant = 'primary', slot, slots, styles }: Props = $props();
</script>

<!-- `link.label` is a text and not an attribute, so the link is not spread as a whole. -->
<a href={link?.href} target={link?.target} rel={link?.rel} class={['button', variant, styles.root]}>
	{#if slots.includes('leading_icon')}{@render slot('leading_icon')}{/if}
	<span class={styles.label}>{label}</span>
	{#if slots.includes('trailing_icon')}{@render slot('trailing_icon')}{/if}
	{#if slots.includes('badge')}{@render slot('badge')}{/if}
</a>

<style>
	.button {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 1rem;
		border: 1px solid var(--snaga-ink);
		color: var(--snaga-ink);
		text-decoration: none;
	}
	.primary {
		background: var(--snaga-ink);
		color: var(--snaga-paper);
	}
	.button:hover {
		text-decoration: underline;
	}
	.button:focus-visible {
		outline: 2px solid var(--snaga-ink);
		outline-offset: 2px;
	}
</style>
