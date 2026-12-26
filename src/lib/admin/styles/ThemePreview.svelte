<script lang="ts">
	import { untrack } from 'svelte';
	import type { SetSample } from '../../server/globals/globals-types.ts';
	import { breakpoints, type Breakpoint } from '../../styles.ts';
	import { api } from '../api.ts';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import SearchSelect, { type SearchResult } from '../ui/SearchSelect.svelte';
	import ViewTabs from '../ui/ViewTabs.svelte';
	import { fitOf } from '../visual/canvas.ts';
	import SitePreview, { type PreviewTarget } from '../visual/SitePreview.svelte';

	/** A page of the site with the variables as this person has them now. */
	const nameOf = ({ title, isLive }: SetSample) => (isLive ? title : `${title} · Draft`);

	let sample = $state.raw<SetSample>();
	let hasNone = $state(false);
	let offers: SetSample[] = [];
	async function findPages(search: string): Promise<SearchResult> {
		const result = await api('GET', `styles/samples?${new URLSearchParams({ search })}`);
		if (!result.ok) return { failure: result.message };
		offers = result.data.samples;
		return {
			options: offers.map((one) => ({ value: one.id, label: nameOf(one), title: nameOf(one) })),
			more: result.data.more,
		};
	}

	let target = $state.raw<PreviewTarget>();
	let latest = 0;
	/** The page asks the server again, also when it is the same one. */
	export async function refresh() {
		const request = ++latest;
		if (!sample) {
			const found = await findPages('');
			if (request !== latest) return;
			if ('failure' in found) {
				target = 'unavailable';
				return;
			}
			hasNone = offers.length === 0;
			sample = offers[0];
			if (!sample) return;
		}
		// Neither a handle nor a locale has a dot or a slash.
		const [, collection, key, locale] = /^([^/]+)\/([^.]+)\.(.+)$/.exec(sample.id)!;
		const result = await api(
			'GET',
			`collections/${collection!}/entries/${key!}/preview?${new URLSearchParams({ locale: locale! })}`,
		);
		if (request === latest) target = result.ok ? result.data : 'unavailable';
	}
	$effect(() => untrack(() => void refresh()));

	let mode = $state<'light' | 'dark'>('light');
	let device = $state<Breakpoint>('desktop');
	const size = $derived(breakpoints.find(({ handle }) => handle === device)!);
	let width = $state(0);
	let height = $state(0);
	const scale = $derived(fitOf(size.width, width));
</script>

<!-- Nothing is chosen on the page, so it has no frames. -->
{#snippet noFrames()}{/snippet}

<Card as="section" padding={4} aria-labelledby="theme-preview" class="flex h-full flex-col gap-3">
	<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
		<h2 id="theme-preview" class="text-lg font-semibold">Preview</h2>
		<div class="flex flex-wrap gap-x-4 gap-y-2">
			<ViewTabs
				label="Mode of the site"
				options={[
					{ value: 'light', label: 'Light' },
					{ value: 'dark', label: 'Dark' },
				]}
				bind:value={mode}
			/>
			<ViewTabs
				label="Width of the site"
				options={breakpoints.toReversed().map(({ handle, label }) => ({ value: handle, label }))}
				bind:value={device}
			/>
		</div>
	</div>
	{#if hasNone}
		<p class="text-muted-foreground">
			The site has no page that you can see yet. The variables can be edited without it.
		</p>
	{:else}
		<Field id="preview-page" label="Page">
			{#snippet children(control)}
				<SearchSelect
					{...control}
					value={sample?.id ?? ''}
					label={sample ? nameOf(sample) : ''}
					empty="No page matches"
					find={findPages}
					onchoose={(id) => {
						sample = offers.find((one) => one.id === id) ?? sample;
						target = undefined;
						void refresh();
					}}
				/>
			{/snippet}
		</Field>
		<div
			class="relative min-h-0 flex-1 overflow-hidden border bg-page"
			bind:clientWidth={width}
			bind:clientHeight={height}
		>
			{#if width > 0}
				<div
					class="absolute inset-y-0 left-1/2 -translate-x-1/2"
					style:width="{size.width * scale}px"
				>
					<SitePreview
						class="absolute inset-0"
						{target}
						thing="page"
						interactive={false}
						selected={undefined}
						label={undefined}
						theme={mode}
						size={{ width: size.width, height: height / scale, scale }}
						overlay={noFrames}
						fallback="The variables can still be edited."
						onselect={() => {}}
						onkey={() => {}}
						onretry={() => {
							target = undefined;
							void refresh();
						}}
					/>
				</div>
			{/if}
		</div>
	{/if}
</Card>
