<script lang="ts">
	import type { Snippet } from 'svelte';
	import Caption from './Caption.svelte';
	import LocaleBadge from './LocaleBadge.svelte';
	import Tabs from './Tabs.svelte';

	interface Props {
		/** The origin locale comes first. */
		locales: string[];
		locale: string;
		isFilled: (locale: string) => boolean;
		isOutdated?: (locale: string) => boolean;
		/** Fields of the chosen locale. */
		children: Snippet;
	}
	let { locales, locale = $bindable(), isFilled, isOutdated, children }: Props = $props();
</script>

{#if locales.length === 1}
	{@render children()}
{:else}
	<Tabs
		label="Locale"
		value={locale}
		tabs={locales.map((value) => ({ value, label: value.toUpperCase() }))}
		onchange={(next) => (locale = next)}
	>
		{#snippet tab({ value })}
			<LocaleBadge
				locale={value}
				status={isFilled(value) ? 'published' : undefined}
				outdated={isOutdated?.(value) ?? false}
				meaning={isFilled(value) ? 'Has text' : 'No text'}
			/>
			{#if value === locales[0]}
				<Caption as="span" tone="inherit" class="ml-1">Origin</Caption>
			{/if}
		{/snippet}
		{@render children()}
	</Tabs>
{/if}
