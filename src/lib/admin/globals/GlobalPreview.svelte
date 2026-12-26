<script lang="ts">
	import { untrack } from 'svelte';
	import { withEdit } from '../../preview/messages.ts';
	import type {
		GlobalView,
		SampleChoices,
		SetPreview,
		SetSample,
	} from '../../server/globals/globals-types.ts';
	import type { PreviewAddress } from '../../server/visual/preview.ts';
	import { api } from '../api.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import { count } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import SearchSelect, { type SearchResult } from '../ui/SearchSelect.svelte';
	import Select from '../ui/Select.svelte';
	import SitePreview, { type PreviewTarget } from '../visual/SitePreview.svelte';
	import { initially } from '../initially.ts';

	/** What the site shows with the values in the form. Nothing is saved for it. */
	interface Props {
		form: DraftForm;
		handle: string;
		preview: GlobalView['preview'];
	}
	let { form, handle, preview }: Props = $props();
	const { locale } = $derived(form);
	const WIDTH = 960;
	const HEIGHT = 280;

	let section = $state(initially(() => preview.section));
	/** The first pages of the section and how many it has. */
	let list = $state.raw<SampleChoices>(initially(() => preview));
	let sample = $state.raw<SetSample | undefined>(initially(() => preview.samples[0]));
	let offers: SetSample[] = [];
	const nameOf = ({ title, isLive }: SetSample) => (isLive ? title : `${title} · Draft`);

	function ask(of: string, more: Record<string, string>) {
		const query = new URLSearchParams({ locale, section: of, ...more });
		return api('GET', `globals/${handle}/samples?${query}`);
	}
	async function findPages(search: string): Promise<SearchResult> {
		const result = await ask(section, { search });
		if (!result.ok) return { failure: result.message };
		offers = result.data.samples;
		return {
			options: offers.map((one) => ({ value: one.id, label: nameOf(one), title: nameOf(one) })),
			more: result.data.more,
		};
	}
	let latestList = 0;
	/** Another section can be on other pages. */
	async function changeSection(next: string) {
		section = next;
		const request = ++latestList;
		const result = await ask(next, sample ? { id: sample.id } : {});
		if (request !== latestList || !result.ok) return;
		list = result.data;
		sample = result.data.selected ?? result.data.samples[0];
	}

	let address = $state.raw<PreviewTarget>();
	let edit = $state.raw<{ name: string }>();
	const target = $derived(
		typeof address === 'object' && address.href && edit
			? { href: withEdit(address.href, edit.name) }
			: typeof address === 'string' || (address && !address.href)
				? address
				: undefined,
	);
	let width = $state(0);
	const scale = $derived(width / WIDTH || 1);

	let latestPage = 0;
	async function locate() {
		const request = ++latestPage;
		if (!sample) return;
		const [collection, key] = sample.id.split('/');
		const result = await api(
			'GET',
			`collections/${collection!}/entries/${key!}/preview?${new URLSearchParams({ locale })}`,
		);
		if (request === latestPage) address = result.ok ? result.data : 'unavailable';
	}
	const sampleId = $derived(sample?.id);
	$effect(() => {
		void sampleId;
		untrack(() => void locate());
	});
	let latest = 0;
	async function show(data: Record<string, unknown>) {
		const request = ++latest;
		const result = await api('POST', `globals/${handle}/preview`, { locale, data });
		if (request !== latest) return;
		// A value that is not finished yet leaves the page as it was.
		if (result.ok) edit = { name: result.data.edit };
		else if (!edit) address = 'unavailable';
	}
	let isShown = false;
	$effect(() => {
		const data = $state.snapshot(form.values);
		const wait = setTimeout(() => untrack(() => void show(data)), isShown ? 300 : 0);
		isShown = true;
		return () => clearTimeout(wait);
	});
</script>

<Card as="section" padding={4} aria-labelledby="set-preview">
	<h2 id="set-preview" class="text-lg font-semibold">Preview</h2>
	<div class="mt-4 grid grid-cols-2 gap-3">
		<Field id="preview-page" label="Page">
			{#snippet children(control)}
				<SearchSelect
					{...control}
					value={sampleId ?? ''}
					label={sample ? nameOf(sample) : ''}
					empty="No page matches"
					find={findPages}
					onchoose={(id) => (sample = offers.find((one) => one.id === id) ?? sample)}
				/>
			{/snippet}
		</Field>
		<Field id="preview-section" label="Section">
			{#snippet children(control)}
				<Select
					{...control}
					bind:value={() => section, (next) => void changeSection(next)}
					emptyLabel="Whole page"
					options={preview.sections.map(({ handle, title }) => ({ value: handle, label: title }))}
				/>
			{/snippet}
		</Field>
	</div>
	<div class="relative mt-4 border" style:height="{HEIGHT}px" bind:clientWidth={width}>
		{#if width > 0}
			<SitePreview
				class="absolute inset-0"
				{target}
				thing="page"
				interactive={false}
				selected={section ? `sections.${section}` : undefined}
				label={undefined}
				size={{ width: WIDTH, height: HEIGHT / scale, scale }}
				onselect={() => {}}
				onkey={() => {}}
				onretry={() => {
					address = undefined;
					void locate();
					void show($state.snapshot(form.values));
				}}
			/>
		{/if}
	</div>
	<div class="mt-4 border-t pt-4">
		<Caption>
			{count(list.live, 'live page')} / {count(list.drafts, 'draft')}
		</Caption>
		<p class="mt-1 text-muted-foreground">
			{section ? 'These pages have the section.' : 'Any of them can show this set.'} The page and the
			section here only change the example.
		</p>
	</div>
</Card>
