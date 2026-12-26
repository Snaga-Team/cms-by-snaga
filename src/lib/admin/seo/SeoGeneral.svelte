<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { ANY_CONTAINER, assetTypes, isImage, type AssetType } from '../../asset-types.ts';

	import { siteName } from '../access/roles.ts';
	import type { SeoForm } from './seo-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import AssetsField from '../assets/AssetsField.svelte';
	import SeoPreview from './SeoPreview.svelte';
	import SeoHeader from './SeoHeader.svelte';
	import SeoText from './SeoText.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import { initially } from '../initially.ts';

	let { form }: { form: SeoForm } = $props();
	const { origin } = initially(() => form);
	const originName = siteName(origin);
	const { locale } = $derived(form);
	type TextName = 'site_name' | 'title' | 'description';
	let isShown = $state(false);

	const readonly = $derived(!form.mayEdit(locale));
	const mayAny = $derived(form.view.may.locales.length > 0);
	const labels: Record<TextName, string> = {
		site_name: 'Site name',
		title: 'Default title template',
		description: 'Default description',
	};
	/** Where the text on the screen comes from. */
	function sourceOf(name: TextName): string | undefined {
		if (form.own(name, locale)) return locale === origin ? undefined : 'Custom';
		if (locale !== origin && form.own(name, origin)) return `Inherited · ${originName}`;
		if (name === 'title') return 'Default';
		if (name === 'site_name') return form.view.isNameInGlobals ? 'From Globals' : 'From the config';
		return form.view.behind.description[locale] ? 'From Globals' : undefined;
	}
	const favicon = {
		type: 'assets',
		handle: 'favicon',
		label: 'Favicon',
		required: false,
		localizable: false,
		container: ANY_CONTAINER,
		folder: '',
		max: 1,
		types: (Object.keys(assetTypes) as AssetType[]).filter(isImage),
	} as const;

	async function focus(id: string) {
		await tick();
		document.getElementById(id)?.focus();
	}
</script>

<SeoHeader {form} current="general" />

<div class="flex flex-wrap items-start gap-6">
	<div class="flex min-w-0 flex-[3_1_30rem] flex-col gap-4">
		<Card as="section" class="flex flex-col gap-6" aria-labelledby="seo-site">
			<div class="flex flex-wrap items-center gap-2">
				<h2 id="seo-site" class="mr-auto font-display text-2xl font-semibold">Site information</h2>
				{#if form.view.sites.length > 1}
					<Select
						bind:value={form.locale}
						aria-label="Locale"
						class="w-44"
						options={form.view.sites.map(({ locale: value }) => ({
							value,
							label: value === origin ? `${siteName(value)} · Origin` : siteName(value),
						}))}
					/>
				{/if}
				<ActionsMenu label="Site information actions" variant="outline">
					<MenuItem onSelect={() => (isShown = true)}>View configuration</MenuItem>
					{#if !readonly}
						<MenuItem onSelect={() => form.reset(locale)}>
							{locale === origin ? 'Reset to defaults' : `Reset to ${originName}`}
						</MenuItem>
					{/if}
				</ActionsMenu>
			</div>
			<SeoText
				{form}
				name="site_name"
				label={labels.site_name}
				{locale}
				source={sourceOf('site_name')}
				variables={form.view.variables}
				{readonly}
			/>
			<SeoText
				{form}
				name="title"
				label={labels.title}
				{locale}
				source={sourceOf('title')}
				isTemplate
				variables={form.view.variables}
				{readonly}
			/>
			<SeoText
				{form}
				name="description"
				label={labels.description}
				{locale}
				source={sourceOf('description')}
				isLong
				hint={'Variables such as {title} work here too.'}
				variables={form.view.variables}
				{readonly}
			/>
			<CheckboxRow class="w-fit" bind:checked={form.fallback} disabled={!form.mayShare}>
				Use as fallback on all pages
			</CheckboxRow>
			<Field
				id="seo-favicon"
				label="Favicon"
				hint="The icon of the site in tabs and search results. A square image of 180 px or more."
				error={form.errors.favicon}
			>
				{#snippet children(control)}
					<AssetsField
						field={favicon}
						{control}
						bind:value={
							() => form.favicon,
							(next) =>
								(form.favicon = ((next ?? []) as { asset: string }[]).map(({ asset }) => ({
									asset,
								})))
						}
						saved={form.view.favicon}
						files={form.files}
						{locale}
						originLocale={origin}
						seesLibrary={form.view.seesLibrary}
						readonly={!form.mayShare}
						hasAlt={false}
						onfiles={form.learnFiles}
					/>
				{/snippet}
			</Field>
			{#if mayAny && !form.view.may.shared}
				<p class="text-muted-foreground">
					The favicon, the fallback and the verification are the same on all sites. Changing them
					needs a role for all sites.
				</p>
			{/if}
		</Card>
		<Card as="section" class="flex flex-col gap-6" aria-labelledby="seo-proofs">
			<h2 id="seo-proofs" class="font-display text-2xl font-semibold">Site verification</h2>
			{#each form.proofs as proof (proof.id)}
				{const error = $derived(form.errors[`proof.${proof.id}`])}
				{#if proof.label}
					<Field id="seo-proof-{proof.id}" label={proof.label} {error}>
						{#snippet children(control)}{@render token(proof.id, proof.content, control)}{/snippet}
					</Field>
				{:else}
					<div class="flex flex-wrap items-start gap-2">
						<Field id="seo-proof-{proof.id}" label="Metatag name" {error} class="flex-[1_1_12rem]">
							{#snippet children(control)}
								<Input
									{...control}
									bind:value={
										() => proof.name, (next) => form.setProof(proof.id, 'name', String(next ?? ''))
									}
									readonly={!form.mayShare}
									autocomplete="off"
									spellcheck={false}
								/>
							{/snippet}
						</Field>
						<Field id="seo-token-{proof.id}" label="Token" class="flex-[1_1_12rem]">
							{#snippet children(control)}{@render token(
									proof.id,
									proof.content,
									control,
								)}{/snippet}
						</Field>
						{#if form.mayShare}
							<Button
								variant="ghost"
								size="icon"
								class="mt-7"
								aria-label="Remove {proof.name || 'verification'}"
								onclick={() => {
									form.removeProof(proof.id);
									void focus('seo-add-proof');
								}}
							>
								<X aria-hidden="true" />
							</Button>
						{/if}
					</div>
				{/if}
			{/each}
			{#if form.mayShare}
				<Button
					id="seo-add-proof"
					variant="outline"
					class="self-start"
					onclick={() => void focus(`seo-proof-${form.addProof()}`)}
				>
					<Plus aria-hidden="true" />
					Add verification
				</Button>
			{/if}
		</Card>
	</div>
	<div class="flex min-w-0 flex-[2_1_20rem]">
		<SeoPreview {form} {locale} />
	</div>
</div>

{#snippet token(
	id: number,
	content: string,
	control: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined },
)}
	<Input
		{...control}
		bind:value={() => content, (next) => form.setProof(id, 'content', String(next ?? ''))}
		readonly={!form.mayShare}
		autocomplete="off"
		spellcheck={false}
	/>
{/snippet}

<Dialog
	bind:open={isShown}
	title="Configuration"
	description="The saved settings as they are in seo/settings.yaml. Unsaved changes are not here."
	class="max-w-160"
>
	<pre class="overflow-x-auto bg-secondary p-3 font-mono text-xs">{form.view.yaml ||
			'There is no file yet: the site uses the defaults.'}</pre>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (isShown = false)}>Close</Button>
	{/snippet}
</Dialog>
