<script lang="ts" module>
	export type PreviewView = 'search' | 'social' | 'x';
</script>

<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { CardsView } from '../../server/seo/seo-preview.ts';
	import type { XCard } from '../../server/seo/seo-settings.ts';
	import DeviceTabs from '../ui/DeviceTabs.svelte';
	import SearchResult from '../ui/SearchResult.svelte';
	import ViewTabs from '../ui/ViewTabs.svelte';
	import SocialCard from './SocialCard.svelte';

	/** One page in a search engine, in a network with Open Graph and on X. */
	interface Props {
		search: Omit<ComponentProps<typeof SearchResult>, 'isMobile'>;
		cards: {
			[Name in keyof CardsView]: Pick<
				ComponentProps<typeof SocialCard>,
				'title' | 'description' | 'image'
			>;
		};
		card: XCard;
		view: PreviewView;
		isMobile: boolean;
	}
	let { search, cards, card, view = $bindable(), isMobile = $bindable() }: Props = $props();
</script>

<div class="flex flex-col gap-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<ViewTabs
			label="Preview of"
			options={[
				{ value: 'search', label: 'Search' },
				{ value: 'social', label: 'Social' },
				{ value: 'x', label: 'X Cards' },
			]}
			bind:value={view}
		/>
		<DeviceTabs bind:isMobile />
	</div>
	{#if view === 'search'}
		<SearchResult {...search} {isMobile} />
	{:else if view === 'social'}
		<SocialCard label="Social card" {...cards.social} {isMobile} />
	{:else}
		<SocialCard label="X card" {...cards.x} isSmall={card === 'summary'} {isMobile} />
	{/if}
</div>
