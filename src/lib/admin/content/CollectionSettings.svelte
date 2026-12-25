<script lang="ts">
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { adminPath, PAGES } from '../../admin-path.ts';
	import type { CollectionSettings } from '../../server/content/collection-changes.ts';
	import type { LookReview, RouteReview } from '../../server/content/content-types.ts';
	import { api, type ApiResult, type FieldError } from '../api.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import PrefixedInput from '../ui/PrefixedInput.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import ReviewLook from './ReviewLook.svelte';
	import ReviewRoute from './ReviewRoute.svelte';
	import { defaultsHref } from '../seo/seo-defaults.svelte.ts';
	import NotFound from '../NotFound.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new one for another collection. */
	interface Props {
		collection: string;
		seesBlueprints: boolean;
		seesSeo: boolean;
	}
	let { collection, seesBlueprints, seesSeo }: Props = $props();
	const path = initially(() => `collections/${collection}/settings` as const);

	let result = $state.raw<ApiResult<CollectionSettings>>();
	let title = $state('');
	let route = $state('');
	let template = $state('');
	let busy = $state(false);
	let failure = $state.raw<{ status: number; message: string }>();
	let errors = $state.raw<FieldError[]>([]);

	/** Pages that move. They are saved only after the person sees them. */
	let review = $state.raw<RouteReview>();
	/** Pages that look different. */
	let look = $state.raw<LookReview>();
	/** What the person has already agreed to. */
	let agreed: { reviewed?: string; reviewedLook?: string; redirect?: boolean } = {};

	const saved = $derived(result?.ok ? result.data : undefined);
	const dirty = $derived(
		saved !== undefined &&
			(title !== saved.title ||
				route !== (saved.route?.slice(1) ?? '') ||
				template !== (saved.template ?? '')),
	);
	/** The list with its filters. */
	const back = $derived.by(() => {
		const params = new URLSearchParams(page.url.search);
		params.delete('view');
		return `/admin/${adminPath(collection)}${params.size > 0 ? `?${params}` : ''}`;
	});
	const errorOf = (name: string) => errors.find((error) => error.handle === name)?.message;

	function reset() {
		title = saved?.title ?? '';
		route = saved?.route?.slice(1) ?? '';
		template = saved?.template ?? '';
		agreed = {};
		errors = [];
		failure = undefined;
	}
	async function load() {
		result = undefined;
		result = await api('GET', path);
		reset();
	}
	void load();

	async function save(consent: typeof agreed = {}) {
		if (busy || !dirty) return;
		agreed = { ...agreed, ...consent };
		busy = true;
		const wanted = route.trim().replace(/^\/+/, '');
		const answer = await api('PUT', path, {
			title,
			route: wanted && `/${wanted}`,
			seen: saved!.seen,
			...(saved!.templates && { template }),
			...agreed,
		});
		busy = false;
		if (answer.ok) {
			result = answer;
			reset();
			toast.success('Settings saved');
			return;
		}
		const details = answer.details as { error?: string } | undefined;
		if (details?.error === 'review' || details?.error === 'review-look') {
			errors = [];
			failure = undefined;
			if (details.error === 'review') review = details as RouteReview;
			else look = details as LookReview;
			return;
		}
		agreed = {};
		errors = answer.errors;
		failure = answer.errors.length > 0 ? undefined : answer;
		const first = answer.errors[0]?.handle;
		if (first) document.getElementById(`settings-${first}`)?.focus();
	}
	const headClass = 'font-display text-xl font-semibold';
</script>

{#if !result}
	<div class="flex flex-col gap-6" role="status" aria-label="Loading the settings">
		<Skeleton class="h-10 w-60" />
		<Skeleton class="h-60 w-full" />
	</div>
{:else if saved}
	<form
		class="contents"
		onsubmit={(event) => {
			event.preventDefault();
			void save();
		}}
		novalidate
	>
		<PageHeader title="{saved.title} settings" context={saved.title} {back}>
			<p class="flex min-h-8 items-center text-muted-foreground" role="status">
				{busy ? 'Saving…' : dirty ? 'Unsaved changes' : ''}
			</p>
			<Button variant="outline" disabled={!dirty || busy} onclick={reset}>Discard</Button>
			<Button type="submit" disabled={!dirty || busy}>Save changes</Button>
		</PageHeader>
		{#if failure}
			<div class="mb-4">
				<Alert title="The settings were not saved">
					<p>{failure.message}</p>
					{#if failure.status === 409}
						<Button variant="outline" size="sm" class="mt-2" onclick={load}>
							Discard edits and load them again
						</Button>
					{/if}
				</Alert>
			</div>
		{/if}
		<div class="flex flex-col gap-4">
			<Card as="section" aria-labelledby="general">
				<h2 id="general" class={headClass}>General</h2>
				<div class="mt-4 grid grid-cols-2 gap-4 max-sm:grid-cols-1">
					<Field id="settings-title" label="Title" error={errorOf('title')}>
						{#snippet children(control)}
							<Input {...control} bind:value={title} required autocomplete="off" />
						{/snippet}
					</Field>
					<Field
						id="settings-handle"
						label="Handle"
						hint="Files and links refer to it, so it does not change."
					>
						{#snippet children(control)}
							<Input {...control} value={saved.handle} readonly />
						{/snippet}
					</Field>
				</div>
				<h2 class={[headClass, 'mt-6 border-t pt-6']}>Address</h2>
				{#if collection === PAGES}
					<p class="mt-4 text-muted-foreground">Addresses of pages come from the page tree.</p>
				{:else}
					<div class="mt-4 grid grid-cols-2 gap-4 max-sm:grid-cols-1">
						<Field
							id="settings-route"
							label="Route"
							error={errorOf('route')}
							hint="Empty: entries have no pages of their own."
						>
							{#snippet children(control)}
								<PrefixedInput
									{...control}
									prefix="/"
									bind:value={route}
									placeholder="{saved.handle}/{'{slug}'}"
								/>
							{/snippet}
						</Field>
					</div>
				{/if}
			</Card>
			<Card as="section" aria-labelledby="structure">
				<h2 id="structure" class={headClass}>Structure</h2>
				{#if saved.templates}
					<div class="mt-4 grid grid-cols-2 gap-4 max-sm:grid-cols-1">
						<Field
							id="settings-template"
							label="Template"
							error={errorOf('template')}
							hint="Around the content of every entry. Only published templates are here."
						>
							{#snippet children(control)}
								<Select
									{...control}
									bind:value={template}
									options={saved.templates!.map(({ handle, title }) => ({
										value: handle,
										label: title,
									}))}
									emptyLabel="None: the markup of the site"
									placeholder="None: the markup of the site"
								/>
							{/snippet}
						</Field>
					</div>
				{/if}
				<dl class="mt-4 grid grid-cols-2 gap-4 max-sm:grid-cols-1">
					<div>
						<dt class="font-medium">Blueprint</dt>
						<dd class="mt-1 text-muted-foreground">
							{#if seesBlueprints}
								<a
									class="text-foreground underline underline-offset-4"
									href="/admin/blueprints/collections/{saved.handle}"
								>
									{saved.blueprint.title}
								</a>
							{:else}{saved.blueprint.title}{/if}
							· {count(saved.blueprint.fields, 'field')}
						</dd>
					</div>
					<div>
						<dt class="font-medium">Taxonomies</dt>
						<dd class="mt-1 text-muted-foreground">
							{saved.taxonomies.map((one) => one.title).join(', ') ||
								'None. They appear with a Taxonomy field.'}
						</dd>
					</div>
				</dl>
				{#if seesSeo}
					<h2 class={[headClass, 'mt-6 border-t pt-6']}>Defaults</h2>
					<div class="mt-4">
						<h3 class="font-medium">SEO defaults</h3>
						{#if saved.route || collection === PAGES}
							<p class="mt-1 text-muted-foreground">
								The title template and the source of descriptions in search results.
							</p>
							<Button
								variant="outline"
								class="mt-3"
								href={defaultsHref(
									{ kind: 'collections', handle: collection },
									page.url.pathname + page.url.search,
								)}
							>
								Open SEO defaults
							</Button>
						{:else}
							<p class="mt-1 text-muted-foreground">
								Unavailable: entries have no pages of their own.
							</p>
						{/if}
					</div>
				{/if}
			</Card>
		</div>
	</form>
{:else if result && !result.ok && result.status === 404}
	<NotFound thing="Collection" />
{:else if result && !result.ok}
	<TableState title="Unable to load the settings" message={result.message} onretry={load} />
{/if}
{#if review}
	{const { reviewed } = $derived(review)}
	<ReviewRoute
		bind:open={() => true, (open) => !open && (review = undefined)}
		{review}
		onsave={(redirect) => void save({ reviewed, redirect })}
	/>
{/if}
{#if look}
	{const { reviewed: reviewedLook } = $derived(look)}
	<ReviewLook
		bind:open={() => true, (open) => !open && (look = undefined)}
		review={look}
		template={saved?.templates?.find(({ handle }) => handle === template)?.title}
		onsave={() => void save({ reviewedLook })}
	/>
{/if}
<LeaveGuard {dirty} thing="collection" />
