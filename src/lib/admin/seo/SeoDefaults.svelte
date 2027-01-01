<script lang="ts">
	import { page } from '$app/state';
	import { onMount, tick } from 'svelte';
	import type { SeoDefaultsView } from '../../server/seo/seo-defaults-types.ts';
	import type { SeoOwner } from '../../server/seo/seo-types.ts';
	import { api } from '../api.ts';
	import { siteName } from '../access/roles.ts';
	import { apiPath, SeoDefaultsForm } from './seo-defaults.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Switch from '../ui/Switch.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import TableState from '../ui/TableState.svelte';
	import NotFound from '../NotFound.svelte';
	import SchemaFields from './SchemaFields.svelte';
	import SeoPreview from './SeoPreview.svelte';
	import SeoReview from './SeoReview.svelte';
	import SeoRouteRequired from './SeoRouteRequired.svelte';
	import SeoSources from './SeoSources.svelte';
	import SeoText from './SeoText.svelte';
	import SocialFields from './SocialFields.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new one for another owner. */
	interface Props {
		owner: SeoOwner;
		/** The settings of the site have edits too, and the parent asks about them. */
		isSiteChanged: boolean;
	}
	let { owner, isSiteChanged }: Props = $props();
	const path = initially(() => apiPath(owner));

	let form = $state.raw<SeoDefaultsForm>();
	let failure = $state.raw<{ status: number; message: string }>();
	let locale = $state('');
	let discarding = $state(false);
	let tab = $state(
		page.url.searchParams.get('tab') === 'structured-data' ? 'structured-data' : 'general',
	);

	const LIST = '/admin/seo/collections';
	// Only a page of the admin: the address can come from anywhere.
	const from = page.url.searchParams.get('from') ?? '';
	const back = from.startsWith('/admin/') ? from : LIST;
	const title = $derived(form?.view.title ?? 'Collection');
	const context = $derived(
		back.startsWith(LIST)
			? 'Collections'
			: back.startsWith('/admin/seo/')
				? 'Structured data'
				: owner.kind === 'collections'
					? `${title} settings`
					: title,
	);

	async function load() {
		failure = undefined;
		const result = await api('GET', path);
		if (!result.ok) return void (failure = result);
		form = new SeoDefaultsForm(result.data);
		locale = result.data.may.locales[0] ?? form.origin;
		const [broken] = form.view.schemaProblems;
		if (tab === 'structured-data' && broken) await focusOn(`schema.${broken.property}`);
	}
	onMount(() => void load());

	const isReadonly = $derived(!form?.view.may.locales.includes(locale));
	const source = $derived.by(() => {
		if (!form) return undefined;
		if (form.own('title', locale)) return 'Custom';
		const isInherited = locale !== form.origin && form.own('title', form.origin);
		return isInherited ? `Inherited · ${siteName(form.origin)}` : 'From site';
	});

	async function focusOn(key: string) {
		await tick();
		document.getElementById(`seo-${key.replace(/[./]/g, '-')}`)?.focus();
	}
	async function save() {
		if (!form || (await form.save()) || form.review) return;
		const [first] = Object.keys(form.errors);
		if (!first) return;
		const [name, at] = first.split('.');
		if (name === 'schema') {
			tab = 'structured-data';
			return focusOn(first);
		}
		if (name === 'source') {
			tab = form.sources.images.some(({ id }) => String(id) === at) ? 'social' : 'general';
		} else {
			if (at) locale = at;
			tab = /^(social|x)_/.test(name!) ? 'social' : 'general';
		}
		await tick();
		document.getElementById(name === 'source' ? `seo-source-${at}` : `seo-${name}`)?.focus();
	}
</script>

{#if failure?.status === 404}
	<NotFound thing={owner.kind === 'collections' ? 'Collection' : 'Taxonomy'} />
{:else if failure}
	<TableState title="Unable to load the settings" message={failure.message} onretry={load} />
{:else if !form}
	<div class="flex flex-col gap-6" role="status" aria-label="Loading the settings">
		<Skeleton class="h-10 w-60" />
		<Skeleton class="h-80 w-full" />
	</div>
{:else}
	{const { view } = $derived(form)}
	<PageHeader title="{title} SEO" {context} {back}>
		{#if view.mayEdit}
			<p class="self-center text-xs text-muted-foreground" role="status">
				{form.saving ? 'Saving…' : form.dirty ? 'Unsaved changes' : ''}
			</p>
			<Button
				variant="outline"
				disabled={!form.dirty || form.saving}
				onclick={() => (discarding = true)}
			>
				Discard
			</Button>
			<Button onclick={save} disabled={!form.dirty || form.saving}>Save changes</Button>
		{/if}
	</PageHeader>
	{#if form.message}
		<div class="mb-5"><Alert title="Your changes are not saved">{form.message}</Alert></div>
	{/if}
	{#if !view.route}
		<Card as="section" class="flex max-w-160 flex-col gap-4">
			<SeoRouteRequired {owner} mayRoute={view.mayRoute} />
		</Card>
	{:else}
		<div class="flex flex-wrap items-start gap-6">
			<Card
				as="section"
				class="flex min-w-0 flex-[3_1_30rem] flex-col gap-6"
				aria-labelledby="seo-defaults"
			>
				<div class="flex flex-wrap items-center gap-2">
					<h2 id="seo-defaults" class="mr-auto font-display text-2xl font-semibold">
						{title} defaults
					</h2>
					{#if view.sites.length > 1}
						<Select
							bind:value={locale}
							aria-label="Locale"
							class="w-44"
							options={view.sites.map(({ locale: value }) => ({
								value,
								label: value === form?.origin ? `${siteName(value)} · Origin` : siteName(value),
							}))}
						/>
					{/if}
				</div>
				<Caption verbatim>{view.route}</Caption>
				<Tabs
					label="Defaults"
					value={tab}
					tabs={[
						{ value: 'general', label: 'General' },
						{ value: 'social', label: 'Social sharing' },
						...(owner.kind === 'collections'
							? [{ value: 'structured-data', label: 'Structured data' }]
							: []),
					]}
					onchange={(next) => (tab = next)}
				>
					<div class="flex flex-col gap-6">
						{#if tab === 'general'}{@render general(
								form,
							)}{:else if tab === 'social'}{@render social(form)}{:else}{@render structured(
								form,
							)}{/if}
					</div>
				</Tabs>
				{#if view.mayEdit && !view.may.shared}
					<p class="text-muted-foreground">
						The fields, the order of sources and the images are the same on all sites. Changing them
						needs a role for all sites.
					</p>
				{/if}
			</Card>
			<div class="flex min-w-0 flex-[2_1_20rem]">
				<SeoPreview
					isCode={tab === 'structured-data'}
					start={tab === 'social' ? 'social' : 'search'}
					{form}
					{locale}
					path={`${path}/preview`}
					source="seo/pages?{new URLSearchParams({ owner: `${owner.kind}/${owner.handle}` })}"
				/>
			</div>
		</div>
	{/if}
	<SeoReview {form} />
	<AlertDialog
		bind:open={discarding}
		title="Discard changes?"
		description="Everything that you have not saved for {title} is lost."
		confirm="Discard"
		onconfirm={form.discard}
	/>
	<!-- One question is enough: outside of SEO the parent asks about both. -->
	<LeaveGuard
		dirty={form.dirty}
		thing="form"
		stays={(to) => isSiteChanged && !/^\/admin\/seo(\/|$)/.test(to.pathname)}
	/>
{/if}

{#snippet general(form: SeoDefaultsForm)}
	{const { view } = $derived(form)}
	<div>
		<label class="flex w-fit cursor-pointer items-center gap-2">
			<Switch
				bind:checked={form.hasFields}
				disabled={!view.may.shared}
				aria-describedby="seo-fields-hint"
			/>
			Enable SEO fields
		</label>
		<p id="seo-fields-hint" class="mt-2 text-muted-foreground">
			{form.hasFields
				? `Every ${owner.kind === 'collections' ? 'entry' : 'term'} can have a title and a description of its own.`
				: 'Existing values are kept, but the site does not use them. Indexing stays unchanged.'}
		</p>
	</div>
	<SeoText
		{form}
		name="title"
		label="Title template"
		{locale}
		{source}
		isTemplate
		variables={view.variables}
		readonly={isReadonly}
	/>
	<SeoSources {form} list="description" readonly={!view.may.shared} />
	<div class="flex flex-col gap-4 border-t pt-5">
		<h3 class="text-base font-semibold">Indexing</h3>
		{#each [['index', 'Allow indexing'], ['follow', 'Follow links']] as const as [name, label] (name)}
			<label class="flex w-fit cursor-pointer items-center gap-2">
				<Switch bind:checked={form[name]} disabled={!view.may.indexing} />
				{label}
			</label>
		{/each}
		<p class="text-muted-foreground">
			Pages can only be closed here. What the site closes stays closed.
		</p>
	</div>
{/snippet}

{#snippet structured(form: SeoDefaultsForm)}
	{const { view } = $derived(form)}
	<Field id="seo-schema-type" label="Schema type" error={form.errors['schema.type']}>
		{#snippet children(control)}
			<Select
				{...control}
				bind:value={() => form.schemaType, (type) => form.setSchema(type)}
				options={view.schemas.map(({ type }) => ({ value: type, label: type }))}
				placeholder="None"
				emptyLabel="None"
				disabled={!view.may.schemas}
			/>
		{/snippet}
	</Field>
	{#if form.schema}
		<SchemaFields
			area="schema"
			schema={form.schema}
			map={form.map}
			sources={view.schemaSources}
			errors={form.errors}
			readonly={!view.may.schemas}
			onset={(property, source) => form.setProperty(property, source)}
		/>
		<p class="text-muted-foreground">
			An entry without a value for a property marked * goes without this schema.
		</p>
	{/if}
{/snippet}

{#snippet social(form: SeoDefaultsForm)}
	{const { view } = $derived(form)}
	{const shown = $derived({ form, locale, variables: view.variables })}
	{#if owner.kind === 'collections'}
		<SeoSources {form} list="images" readonly={!view.may.shared} />
	{/if}
	<SocialFields {...shown} network="social" />
	<h3 class="border-t pt-6 text-base font-semibold">X Cards</h3>
	<SocialFields {...shown} network="x" />
{/snippet}
