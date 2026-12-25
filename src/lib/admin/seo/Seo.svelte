<script lang="ts">
	import { onMount } from 'svelte';
	import type { SeoSettingsView } from '../../server/seo/seo-types.ts';
	import type { SeoOwner } from '../../server/seo/seo-types.ts';
	import type { LeaseView } from '../../server/templates/templates-types.ts';
	import { api } from '../api.ts';
	import { SeoForm, type SharedTab } from './seo-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Alert from '../ui/Alert.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Redirects from './Redirects.svelte';
	import SeoCollections from './SeoCollections.svelte';
	import SeoDefaults from './SeoDefaults.svelte';
	import SeoGeneral from './SeoGeneral.svelte';
	import SeoIndexing from './SeoIndexing.svelte';
	import SeoReview from './SeoReview.svelte';
	import SeoSocial from './SeoSocial.svelte';
	import SeoStructured from './SeoStructured.svelte';
	import SeoTabs from './SeoTabs.svelte';

	/** The section SEO. What is not saved stays while the person goes from tab to tab. */
	interface Props {
		tab: SharedTab | 'collections' | 'redirects';
		/** The form of one collection or taxonomy. */
		owner?: SeoOwner | undefined;
	}
	let { tab, owner }: Props = $props();
	let form = $state.raw<SeoForm>();
	let failure = $state('');
	let isGone = false;

	async function load() {
		failure = '';
		const result = await api('GET', 'seo/settings');
		if (!result.ok) return void (failure = result.message);
		const { may } = result.data;
		const lease =
			may.locales.length > 0 || may.social.locales.length > 0 || may.indexing || may.schemas
				? await api('POST', 'seo/settings/lease', { action: 'hold' })
				: undefined;
		if (isGone) return;
		if (lease && !lease.ok) return void (failure = lease.message);
		form = new SeoForm(result.data, lease?.data);
	}
	onMount(() => {
		void load();
		return () => {
			isGone = true;
			form?.close();
		};
	});
</script>

{#if tab === 'redirects'}
	<Redirects edited={form?.editedTabs} />
{:else if tab === 'collections'}
	{#if owner}
		{#key `${owner.kind}/${owner.handle}`}
			<SeoDefaults {owner} isSiteChanged={form?.dirty ?? false} />
		{/key}
	{:else}
		<SeoCollections edited={form?.editedTabs} />
	{/if}
{:else if form && tab === 'social'}
	<SeoSocial {form} />
{:else if form && tab === 'indexing'}
	<SeoIndexing {form} />
{:else if form && tab === 'structured-data'}
	<SeoStructured {form} />
{:else if form}
	<SeoGeneral {form} />
{:else}
	<PageHeader title="SEO settings" context="Tools" />
	<SeoTabs current={tab} />
	{#if failure}
		<Alert title="The settings did not load">
			<p>{failure}</p>
			<Button variant="outline" size="sm" class="mt-2" onclick={load}>Try again</Button>
		</Alert>
	{:else}
		<Skeleton class="h-120 w-full" />
	{/if}
{/if}
{#if form}
	<SeoReview {form} />
	<LeaveGuard
		dirty={form.dirty}
		thing="page"
		stays={(to) => /^\/admin\/seo(\/|$)/.test(to.pathname)}
	/>
{/if}
