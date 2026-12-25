<script lang="ts">
	import { siteName } from '../access/roles.ts';
	import type { SeoForm } from './seo-form.svelte.ts';
	import type { XCard } from '../../server/seo/seo-settings.ts';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import SeoHeader from './SeoHeader.svelte';
	import SeoPreview from './SeoPreview.svelte';
	import SocialFields from './SocialFields.svelte';

	/** What social networks show of pages that say nothing themselves. */
	let { form }: { form: SeoForm } = $props();
	const { social } = $derived(form.view.may);
	const cards: { value: XCard; label: string }[] = [
		{ value: 'summary_large_image', label: 'Summary with large image' },
		{ value: 'summary', label: 'Summary' },
	];
</script>

<SeoHeader {form} current="social" />
<div class="flex flex-wrap items-start gap-6">
	<div class="flex min-w-0 flex-[3_1_30rem] flex-col gap-4">
		<Card as="section" class="flex flex-col gap-6" aria-labelledby="seo-open-graph">
			<div class="flex flex-wrap items-center gap-2">
				<h2 id="seo-open-graph" class="mr-auto font-display text-2xl font-semibold">Open Graph</h2>
				{#if form.view.sites.length > 1}
					<Select
						bind:value={form.locale}
						aria-label="Locale"
						class="w-44"
						options={form.view.sites.map(({ locale: value }) => ({
							value,
							label: value === form.origin ? `${siteName(value)} · Origin` : siteName(value),
						}))}
					/>
				{/if}
			</div>
			<SocialFields {form} network="social" locale={form.locale} variables={form.view.variables} />
			{#if social.locales.length > 0 && !social.shared}
				<p class="text-muted-foreground">
					Images, the card type and the account are the same on all sites. Changing them needs a
					role for all sites.
				</p>
			{/if}
		</Card>
		<Card as="section" class="flex flex-col gap-6" aria-labelledby="seo-x">
			<h2 id="seo-x" class="font-display text-2xl font-semibold">X Cards</h2>
			<Field id="seo-x_card" label="Card type">
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={() => form.card, (next) => (form.card = next as XCard)}
						options={cards}
						disabled={!form.mayShareSocial}
					/>
				{/snippet}
			</Field>
			<Field
				id="seo-x_account"
				label="Account"
				hint="The account of the site, such as @studionorth."
				error={form.errors.x_account}
			>
				{#snippet children(control)}
					<Input
						{...control}
						bind:value={form.account}
						readonly={!form.mayShareSocial}
						autocomplete="off"
						spellcheck={false}
					/>
				{/snippet}
			</Field>
			<SocialFields {form} network="x" locale={form.locale} variables={form.view.variables} />
		</Card>
	</div>
	<div class="flex min-w-0 flex-[2_1_20rem]">
		<SeoPreview {form} locale={form.locale} start="social" />
	</div>
</div>
