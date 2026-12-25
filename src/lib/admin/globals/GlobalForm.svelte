<script lang="ts">
	import { goto } from '$app/navigation';
	import type { GlobalView } from '../../server/globals/globals-types.ts';
	import { DraftForm, localeName } from '../content/draft-form.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import LocaleBadge from '../ui/LocaleBadge.svelte';
	import Select from '../ui/Select.svelte';
	import StatusBadge from '../ui/StatusBadge.svelte';
	import DraftFields from '../content/DraftFields.svelte';
	import DraftPanels from '../content/DraftPanels.svelte';
	import GlobalPreview from './GlobalPreview.svelte';
	import SetDraft from './SetDraft.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new form for another set or locale, so `view` is only the start. */
	let { view }: { view: GlobalView } = $props();
	const { handle, title, locale, originLocale, may } = initially(() => view);
	const form = new DraftForm(
		initially(() => view),
		`globals/${handle}`,
	);
	const { stored } = $derived(form);
	const hasPreview = $derived(view.fields.length > 0 && view.preview.samples.length > 0);

	const locales = $derived(
		view.locales.map((item) =>
			item.locale === locale
				? { ...item, status: stored.state, outdated: Object.keys(stored.outdated).length > 0 }
				: item,
		),
	);
</script>

<SetDraft area="globals" {form} {handle} {title}>
	{#snippet actions(discard)}
		<Button variant="outline" disabled={!discard} onclick={discard}>Discard</Button>
	{/snippet}
	<div class="flex flex-wrap items-start gap-6">
		<Card
			as="section"
			padding={6}
			class="min-w-0 flex-[1_1_36rem] max-sm:p-4"
			aria-labelledby="set-title"
		>
			<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
				<h2 id="set-title" class="font-display text-2xl font-semibold" tabindex="-1">
					{view.blueprint.title}
				</h2>
				{#if locales.length > 1}
					<Select
						class="w-48"
						aria-label="Locale"
						bind:value={
							() => locale, (next) => void goto(`?${new URLSearchParams({ locale: next })}`)
						}
						options={locales.map((item) => ({
							value: item.locale,
							label: `${localeName(item.locale)}${item.locale === originLocale ? ' · Origin' : ''}`,
						}))}
					/>
				{/if}
			</div>
			{#if view.fields.length === 0}
				<Alert variant="info" title="This set has no fields yet">
					Add them to <span class="font-mono text-xs">{view.blueprint.path}</span>, then open the
					set again.
				</Alert>
			{/if}
			<DraftFields
				{form}
				thing="global set"
				hasSidebar={false}
				{originLocale}
				seesLibrary={view.seesLibrary}
				mayCreateTerms={view.mayCreateTerms}
			/>
			{#if may.edit && view.fields.length > 0}
				<p class="mt-6 border-t pt-4 text-muted-foreground">
					Save draft keeps the site unchanged. Review changes shows every page they can reach.
				</p>
			{/if}
		</Card>

		<aside class={['flex flex-col gap-6 max-sm:w-full', hasPreview ? 'w-116' : 'w-80']}>
			<DraftPanels {form} />
			{#if hasPreview}<GlobalPreview {form} {handle} preview={view.preview} />{/if}
			<Card as="section" padding={4} aria-labelledby="on-site">
				<h2 id="on-site" class="text-lg font-semibold">On the site</h2>
				<div class="mt-4 flex min-h-8 items-center justify-between gap-4">
					<span class="text-muted-foreground">Status</span>
					{#if stored.state}
						<StatusBadge status={stored.state} />
					{:else if form.isTranslation}
						Uses {form.originName}
					{:else}
						Missing
					{/if}
				</div>
				<p class="mt-3 border-t pt-3 text-muted-foreground">
					{count(view.livePages, 'live page')} in {localeName(locale)}. The site can show this set
					on any of them.
				</p>
				{#if locales.length > 1}
					<Caption as="h3" tracked class="mt-6">Localization</Caption>
					<ul class="mt-2">
						{#each locales as item (item.locale)}
							<li>
								<a
									href="?locale={item.locale}"
									aria-current={item.locale === locale ? 'page' : undefined}
									class="flex min-h-10 items-center justify-between gap-4 text-muted-foreground hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground"
								>
									{localeName(item.locale)}
									<LocaleBadge locale={item.locale} status={item.status} outdated={item.outdated} />
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</Card>
		</aside>
	</div>
</SetDraft>
