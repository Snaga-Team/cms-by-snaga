<script lang="ts">
	import type { SeoOwner } from '../../server/seo/seo-types.ts';
	import type { SeoPreview } from '../../server/seo/seo-preview.ts';
	import { same } from '../../merge.ts';
	import { api } from '../api.ts';
	import type { ReviewedForm } from './reviewed-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Card from '../ui/Card.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Field from '../ui/Field.svelte';
	import PagePicker from '../ui/PagePicker.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TitleNote from '../ui/TitleNote.svelte';
	import JsonLdPreview from './JsonLdPreview.svelte';
	import PagePreviews, { type PreviewView } from './PagePreviews.svelte';

	/** A published page with the settings as they are in the form, before anyone saves them. */
	interface Props {
		form: Pick<ReviewedForm, 'changes' | 'refuse'>;
		locale: string;
		/** Path of the API. */
		path?: 'seo/settings/preview' | `seo/${SeoOwner['kind']}/${string}/preview`;
		/** Path of the API that finds the pages. */
		source?: string;
		/** What to show first. */
		start?: PreviewView;
		/** Shows structured data instead of the looks. */
		isCode?: boolean;
	}
	let {
		form,
		locale,
		path = 'seo/settings/preview',
		source = 'seo/pages',
		start = 'search',
		isCode = false,
	}: Props = $props();
	let address = $state('');
	/** Until the person chooses another one. */
	let view = $derived(start);
	let isMobile = $state(false);
	let isInherited = $state(false);
	let found = $state.raw<SeoPreview>();
	let failure = $state('');
	/** The form has a mistake, so there is nothing to show with it. */
	let isRefused = $state(false);

	$effect(() => {
		const { changes } = form;
		const body = { changes, locale, ...(address && { address }) };
		let isLate = false;
		const timer = setTimeout(async () => {
			const result = await api('POST', path, body);
			if (isLate) return;
			failure = '';
			isRefused = !result.ok && result.status === 422;
			if (result.ok) found = result.data;
			else if (result.status === 422) form.refuse(result.errors);
			else failure = result.message;
		}, 300);
		return () => {
			isLate = true;
			clearTimeout(timer);
		};
	});
	const hasOwn = $derived(
		found !== undefined &&
			(Object.keys(found.custom).length > 0 || !same(found.cards, found.generalCards)),
	);
	const texts = $derived(
		found && { ...found.general, ...(isInherited ? undefined : found.custom) },
	);
</script>

<Card as="section" class="flex w-full flex-col gap-4" aria-labelledby="seo-preview">
	<h2 id="seo-preview" class="font-display text-2xl font-semibold">
		{isCode ? 'JSON-LD' : 'Preview'}
	</h2>
	<Field id="seo-page" label="Page">
		{#snippet children(control)}
			<PagePicker
				{...control}
				bind:value={address}
				{source}
				placeholder={found?.address
					? `${found.pageTitle} · ${found.address}`
					: 'Sample data. Search pages…'}
			/>
		{/snippet}
	</Field>
	{#if hasOwn && !isCode}
		<CheckboxRow class="w-fit" bind:checked={isInherited}>
			Preview without the page’s own values
		</CheckboxRow>
	{/if}
	<div class="border-t pt-4">
		{#if failure}
			<Alert variant="warning">{failure}</Alert>
		{:else if isCode && isRefused}
			<Alert variant="warning">Correct the form to see the result.</Alert>
		{:else if isCode && found}
			<JsonLdPreview {found} />
		{:else if found && texts}
			<PagePreviews
				search={{ siteName: found.siteName, address: found.address, ...texts }}
				cards={isInherited ? found.generalCards : found.cards}
				card={found.card}
				bind:view
				bind:isMobile
			/>
			<div class="mt-4 empty:hidden">
				{#if view === 'search'}
					<TitleNote title={texts.title} onmobile={() => (isMobile = true)} />
				{/if}
			</div>
		{:else}
			<Skeleton class="h-30 w-full" />
		{/if}
	</div>
</Card>
