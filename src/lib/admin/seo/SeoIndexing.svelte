<script lang="ts">
	import { hostOf } from '../../sites.ts';
	import { NO_DEFAULT, type ImagePreview } from '../../indexing.ts';
	import type { RobotsView } from '../../server/seo/seo-types.ts';
	import { api } from '../api.ts';
	import { siteName } from '../access/roles.ts';
	import type { SeoForm } from './seo-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Disclosure from '../ui/Disclosure.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';
	import Table from '../ui/Table.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import Textarea from '../ui/Textarea.svelte';
	import RobotsFile from './RobotsFile.svelte';
	import SeoHeader from './SeoHeader.svelte';

	/** What search engines may show, and how they find it. */
	let { form }: { form: SeoForm } = $props();
	const { indexing: stored, sites } = $derived(form.view);
	const { indexing } = $derived(form);
	const readonly = $derived(!form.mayIndex);
	const host = $derived(new URL(stored.siteUrl).host);
	const hasSitemap = $derived(!stored.isLocked && stored.index && stored.sitemap);

	let isAdvanced = $state(false);
	let disabling = $state(false);
	let robotsTab = $state('generated');
	let preview = $state.raw<RobotsView>();
	let failure = $state('');
	let checking = $state(false);
	$effect(() => {
		if (form.errors.robots) robotsTab = 'custom';
	});

	const previews: { value: ImagePreview; label: string }[] = [
		{ value: 'none', label: 'None' },
		{ value: 'standard', label: 'Standard' },
		{ value: 'large', label: 'Large' },
	];
	const without = (list: readonly string[], one: string, isOut: boolean) =>
		isOut ? [...list, one] : list.filter((other) => other !== one);

	/** The file as it is going to be, with everything that is not saved. */
	async function showRobots() {
		checking = true;
		failure = '';
		const result = await api('POST', 'seo/settings/robots', { changes: form.changes });
		checking = false;
		if (result.ok) preview = result.data;
		else if (result.errors.length > 0) form.refuse(result.errors);
		else failure = result.message;
	}
</script>

{#snippet toggle(
	name: 'follow' | 'image_index' | 'snippets' | 'hreflang' | 'sitemap',
	label: string,
)}
	<label class="flex w-fit cursor-pointer items-center gap-2" for="seo-{name}">
		<Switch
			id="seo-{name}"
			bind:checked={() => indexing[name], (on) => form.setIndexing(name, on)}
			disabled={readonly}
		/>
		{label}
	</label>
{/snippet}

<SeoHeader {form} current="indexing" />
<div class="flex flex-wrap items-start gap-6">
	<div class="flex min-w-0 flex-[3_1_26rem] flex-col gap-6">
		<Card as="section" class="flex flex-col gap-5" aria-labelledby="seo-visibility">
			<h2 id="seo-visibility" class="font-display text-2xl font-semibold">
				Search engine visibility
			</h2>
			<Badge>{stored.isLocked ? 'Locked' : 'Open'}</Badge>
			{#if stored.isLocked}
				<Alert variant="warning" title="Indexing disabled">
					<p>The environment prevents indexing on this site.</p>
				</Alert>
			{:else}
				<label class="flex w-fit cursor-pointer items-center gap-2" for="seo-index">
					<Switch
						id="seo-index"
						bind:checked={
							() => indexing.index,
							(on) => (on ? form.setIndexing('index', true) : (disabling = true))
						}
						disabled={readonly}
					/>
					Allow indexing
				</label>
				{@render toggle('follow', 'Follow links')}
				<div class="border-y">
					<h3>
						<Disclosure
							open={isAdvanced}
							aria-controls="seo-advanced"
							onclick={() => (isAdvanced = !isAdvanced)}
						>
							Advanced
						</Disclosure>
					</h3>
					<div id="seo-advanced" class="flex flex-col gap-5 pt-2 pb-5" hidden={!isAdvanced}>
						{@render toggle('image_index', 'Allow image indexing')}
						{@render toggle('snippets', 'Allow snippets')}
						<Field id="seo-image_preview" label="Max image preview">
							{#snippet children(control)}
								<Select
									{...control}
									bind:value={
										() => indexing.image_preview,
										(value) => form.setIndexing('image_preview', value as ImagePreview)
									}
									options={previews}
									disabled={readonly}
								/>
							{/snippet}
						</Field>
					</div>
				</div>
			{/if}
		</Card>
		<Card as="section" class="flex flex-col gap-5" aria-labelledby="seo-sitemap-title">
			<h2 id="seo-sitemap-title" class="font-display text-2xl font-semibold">XML sitemap</h2>
			{@render toggle('sitemap', 'Generate sitemap')}
			{#if indexing.sitemap}
				<fieldset
					id="seo-sitemap_exclude"
					tabindex="-1"
					class="flex flex-col gap-2 outline-none"
					aria-describedby={form.errors.sitemap_exclude ? 'seo-sitemap-error' : undefined}
				>
					<legend class="mb-3 font-medium">Include published content from</legend>
					{#each stored.owners as { id, title, hasRoute } (id)}
						<CheckboxRow
							class="min-h-6 w-fit"
							checked={hasRoute && !indexing.sitemap_exclude.includes(id)}
							disabled={readonly || !hasRoute}
							onCheckedChange={(on) =>
								form.setIndexing(
									'sitemap_exclude',
									without(indexing.sitemap_exclude, id, on !== true),
								)}
						>
							<span class={hasRoute ? undefined : 'text-muted-foreground'}>
								{title}{hasRoute ? '' : ' · No public route'}
							</span>
						</CheckboxRow>
					{/each}
				</fieldset>
				{#if form.errors.sitemap_exclude}
					<p id="seo-sitemap-error" class="text-danger-text">{form.errors.sitemap_exclude}</p>
				{/if}
			{/if}
			{#if hasSitemap}
				<Button variant="outline" class="self-start" href="/sitemap.xml" target="_blank">
					Open /sitemap.xml
				</Button>
			{:else}
				<p class="text-muted-foreground">The site has no sitemap now.</p>
			{/if}
		</Card>
	</div>
	<div class="flex min-w-0 flex-[2_1_22rem] flex-col gap-6">
		{#if sites.length > 1}
			<Card as="section" class="flex flex-col gap-5" aria-labelledby="seo-international">
				<h2 id="seo-international" class="font-display text-2xl font-semibold">
					International SEO
				</h2>
				{@render toggle('hreflang', 'Generate hreflang tags')}
				{#if indexing.hreflang}
					<Field
						id="seo-default_locale"
						label="Default version · x-default"
						error={form.errors.default_locale}
					>
						{#snippet children(control)}
							<Select
								{...control}
								bind:value={
									() => indexing.default_locale,
									(value) => form.setIndexing('default_locale', value)
								}
								options={[
									...sites.map(({ locale: value }) => ({
										value,
										label: value === form.origin ? `${siteName(value)} · Origin` : siteName(value),
									})),
									{ value: NO_DEFAULT, label: 'None' },
								]}
								disabled={readonly}
							/>
						{/snippet}
					</Field>
					<Table label="Locales in hreflang tags" plain>
						{#snippet head()}
							<th>Locale</th>
							<th>Site</th>
							<th>Include</th>
						{/snippet}
						{#each sites as { locale, prefix, domain } (locale)}
							<tr>
								<Caption as="td" tone="inherit">{locale}</Caption>
								<td class="wrap-anywhere">{domain ? hostOf(domain) : host}{prefix}</td>
								<td>
									<Checkbox
										aria-label="Include {siteName(locale)}"
										checked={!indexing.hreflang_exclude.includes(locale)}
										disabled={readonly}
										onCheckedChange={(on) =>
											form.setIndexing(
												'hreflang_exclude',
												without(indexing.hreflang_exclude, locale, on !== true),
											)}
									/>
								</td>
							</tr>
						{/each}
					</Table>
				{/if}
			</Card>
		{/if}
		<Card as="section" aria-labelledby="seo-robots-title">
			<h2 id="seo-robots-title" class="mb-4 font-display text-2xl font-semibold">Robots.txt</h2>
			<Tabs
				label="Robots.txt"
				value={robotsTab}
				tabs={[
					{ value: 'generated', label: 'Generated' },
					{ value: 'custom', label: 'Custom rules' },
				]}
				onchange={(next) => (robotsTab = next)}
			>
				<div class="flex flex-col gap-5">
					{#if robotsTab === 'generated'}
						<RobotsFile file={stored.file} />
						<Button variant="outline" class="self-start" href="/robots.txt" target="_blank">
							Open robots.txt
						</Button>
					{:else}
						<Field
							id="seo-robots"
							label="Additional rules"
							error={form.errors.robots}
							hint={stored.isLocked ? 'Not used while the environment is locked.' : undefined}
						>
							{#snippet children(control)}
								<Textarea
									{...control}
									class="min-h-32 font-mono text-xs"
									bind:value={
										() => indexing.robots, (text) => form.setIndexing('robots', text ?? '')
									}
									placeholder="Disallow: /internal/"
									spellcheck={false}
									{readonly}
								/>
							{/snippet}
						</Field>
						<Alert variant="warning" title="Check for conflicts">
							<p>Review the combined file before saving.</p>
						</Alert>
						{#if failure}<Alert title="No preview">{failure}</Alert>{/if}
						{#if !readonly}
							<Button variant="outline" class="self-start" disabled={checking} onclick={showRobots}>
								Preview robots.txt
							</Button>
						{/if}
					{/if}
				</div>
			</Tabs>
		</Card>
	</div>
</div>

<AlertDialog
	bind:open={disabling}
	title="Disable indexing?"
	description="Published pages may disappear from search results."
	confirm="Disable indexing"
	destructive
	onconfirm={() => form.setIndexing('index', false)}
/>
{#if preview}
	{const file = $derived(preview)}
	<Dialog
		bind:open={() => true, (open) => !open && (preview = undefined)}
		title="Preview robots.txt"
		description="With the changes that are not saved yet."
		class="max-w-140"
	>
		<RobotsFile {file} />
		{#snippet footer()}
			<Button onclick={() => (preview = undefined)}>Close</Button>
		{/snippet}
	</Dialog>
{/if}
