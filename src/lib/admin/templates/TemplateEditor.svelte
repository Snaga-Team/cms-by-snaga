<script lang="ts">
	import type { VariantAddress } from '../../api-routes.ts';
	import { goto } from '$app/navigation';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Globe from '@lucide/svelte/icons/globe';
	import Plus from '@lucide/svelte/icons/plus';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { page } from '$app/state';
	import { adminPath, PAGES } from '../../admin-path.ts';
	import { BODY, elementsIn } from '../../composition.ts';
	import type { EntryVersions } from '../../server/content/content-types.ts';
	import type {
		Sample,
		LeaseView,
		TemplatePreview,
		TemplateView,
		VariantReview,
	} from '../../server/templates/templates-types.ts';
	import { api } from '../api.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import { EditorView } from '../visual/editor-view.svelte.ts';
	import { editorsOf, nodesOf } from '../visual/elements.ts';
	import { count } from '../format.ts';
	import { layoutKinds, type LayoutArea } from './layout-kinds.ts';
	import { EditorLease } from './lease.svelte.ts';
	import { LocalCopies } from '../visual/local-copy.ts';
	import { SharedStyles } from '../styles/shared-styles.svelte.ts';
	import { Sources } from './sources.svelte.ts';
	import { Structure } from '../visual/structure.svelte.ts';
	import { TemplateForm } from './template-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import DropdownMenu from '../ui/DropdownMenu.svelte';
	import Field from '../ui/Field.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import SearchSelect, { type SearchResult } from '../ui/SearchSelect.svelte';
	import Select from '../ui/Select.svelte';
	import StatusBadge from '../ui/StatusBadge.svelte';
	import DeleteTemplate from './DeleteTemplate.svelte';
	import DraftAlerts from '../content/DraftAlerts.svelte';
	import DraftInputs from '../content/DraftInputs.svelte';
	import DraftPanels from '../content/DraftPanels.svelte';
	import EditorHeader from '../visual/EditorHeader.svelte';
	import EditorShell from '../visual/EditorShell.svelte';
	import LeaseAlerts from './LeaseAlerts.svelte';
	import NewTemplate from './NewTemplate.svelte';
	import PreviewMenu from '../visual/PreviewMenu.svelte';
	import ReviewVariant from './ReviewVariant.svelte';
	import SectionUses from './SectionUses.svelte';
	import type { PreviewTarget } from '../visual/SitePreview.svelte';
	import StructureDialogs from '../visual/StructureDialogs.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import { initially } from '../initially.ts';

	/**
	 * One layout of a template, shown around an entry of the site, or one variant of a shared section
	 * inside it. The parent makes a new one for another variant, so `view` is only the start.
	 */
	interface Props {
		view: TemplateView;
		/** Undefined: the person never edits it. */
		lease: LeaseView | undefined;
		area: LayoutArea;
		path: VariantAddress;
		user: string;
	}
	let { view, lease: firstLease, area, path, user }: Props = $props();
	const DEFAULT = 'default';
	const { thing, list } = layoutKinds[initially(() => area)];
	const isSection = initially(() => area === 'sections');
	const { handle, variant, variants, may, seesLibrary, originLocale, mayCreateTerms, samples } =
		initially(() => view);
	const isDefault = variant === DEFAULT;

	const frame: EditorView = new EditorView({
		mode: 'visual',
		hasVisual: true,
		focus: (selected) => form.focusField(selected),
	});
	const { menu } = frame;
	const { isVisual } = $derived(frame);
	let gone = $state(false);

	const form = new TemplateForm(
		initially(() => view),
		initially(() => path),
		{
			// Otherwise its control is not on the screen.
			reveal: (path) => {
				if (isVisual) frame.selected = path;
			},
			editMenu: (handle) => {
				// Without the page next to it the whole section is of more use.
				if (isVisual) menu.open(handle, locale);
				else void goto(`/admin/navigation/${handle}?${new URLSearchParams({ locale })}`);
			},
		},
	);
	const { stored, dirty, newer, saving, mayEdit } = $derived(form);

	// ——— One editor at a time ———

	async function meetStored() {
		const result = await api('GET', path);
		if (result.ok) form.meet(result.data);
	}
	/** It is no longer this person's turn, or it is again. */
	async function pass(next: LeaseView, before: LeaseView) {
		if (!next.isMine) allow(false);
		if (next.isMine !== before.isMine || (!next.isMine && !form.dirty)) await meetStored();
		if (next.isMine) allow(true);
		if (next.isMine && !before.isMine) toast.success('You can edit now');
	}
	function allow(isMine: boolean) {
		form.isHeld = !isMine;
		form.mayEdit = may.edit && isMine;
	}
	const lease = initially(
		() =>
			firstLease &&
			new EditorLease(`${area}/${view.handle}/lease`, firstLease, (...of) => pass(...of)),
	);
	if (lease) allow(lease.view.isMine);

	/** What a closed tab or another editor has interrupted is still in this browser. */
	const copies = new LocalCopies(
		initially(() => `${user}:${path}`),
		Math.random().toString(36).slice(2),
	);
	let isKept = $state(false);
	let isRestored = $state(false);
	onMount(() => {
		let isOpen = true;
		void copies.takeLeft().then((left) => {
			if (!isOpen) return;
			if (left && may.edit) {
				form.restore(left);
				if (form.dirty || form.newer) toast('Your unsaved changes are back');
			}
			isRestored = true;
		});
		return () => {
			isOpen = false;
			copies.close();
			lease?.close();
		};
	});
	$effect(() => {
		if (isRestored && !gone) isKept = copies.write(form.unsaved) && form.dirty;
	});
	async function save() {
		const isSaved = await form.save();
		// Someone may have taken it over: the answer of the server says only that it was refused.
		if (!isSaved && lease && !form.newer) void lease.act('hold');
		return isSaved;
	}
	/** The page is asked for again when a shared style on it changes. */
	const shared = new SharedStyles(
		initially(() => user),
		() => void show(),
	);
	onDestroy(shared.close);
	$effect(() => {
		if (isVisual) untrack(() => void shared.load());
	});
	const structure = new Structure(
		form,
		initially(() => path),
		initially(() => user),
		may.edit,
		frame.choose,
	);
	const title = $derived(String(form.values.title || variant));
	const settingsTitle = isSection ? 'Section settings' : 'Template settings';
	const isPublished = $derived(stored.live !== undefined);
	const hasBody = $derived(
		editorsOf(form).some((field) =>
			elementsIn(nodesOf(form, field)).some(({ node }) => node.component === BODY),
		),
	);
	/** Body shows the elements of the entry, so it stays empty without a field for them. */
	const withoutEditor = initially(() => view.collections).filter(
		({ fields }) => !fields.some(({ type }) => type === 'visual_editor'),
	);
	onMount(() => void form.focusField(page.url.searchParams.get('field') ?? undefined));

	// ——— The entry that the layout is shown with ———

	const idOf = ({ collection, key }: { collection: string; key: string }) => `${collection}/${key}`;
	/** The chosen one. It is kept whole, because a search can find one beyond the first. */
	let sample = $state.raw(samples[0]);
	let offers: Sample[] = [];
	const nameOf = ({ title, collection }: Sample) =>
		view.collections.length > 1 ? `${title} · ${collectionOf(collection)?.title}` : title;
	async function findSamples(search: string): Promise<SearchResult> {
		const query = new URLSearchParams({ search });
		const result = await api('GET', `${area}/${view.handle}/samples?${query}`);
		if (!result.ok) return { failure: result.message };
		offers = result.data.samples;
		return {
			options: offers.map((one) => ({ value: idOf(one), label: nameOf(one), title: nameOf(one) })),
			more: result.data.more,
		};
	}
	function chooseSample(id: string) {
		sample = offers.find((one) => idOf(one) === id) ?? sample;
	}
	let wantedLocale = $state(originLocale);
	const locale = $derived(
		sample && !sample.locales.includes(wantedLocale) ? sample.locales[0]! : wantedLocale,
	);
	const collectionOf = (handle: string) => view.collections.find((one) => one.handle === handle);

	let target = $state.raw<PreviewTarget>();
	let data = $state.raw<TemplatePreview['data']>();
	const sources = $derived(
		new Sources({
			collections: view.collections,
			values: () => data,
			files: () => form.files,
			locale,
			originLocale,
			entryHref: (field) =>
				sample &&
				`/admin/${adminPath(sample.collection, sample.key)}?${new URLSearchParams({ locale, field })}`,
		}),
	);

	let latest = 0;
	async function show() {
		const request = ++latest;
		if (!sample) return;
		const { collection, key } = sample;
		const editor = $state.snapshot(form.values.editor) ?? [];
		const result = await api('POST', `${path}/preview`, {
			editor,
			sample: { collection, key, locale },
		});
		if (request !== latest) return;
		if (result.ok) {
			data = result.data.data;
			target = { href: result.data.href };
		}
		// Without a connection the page stays as it is.
		else target ??= 'unavailable';
	}
	let isShown = false;
	$effect(() => {
		// Everything that changes what the site shows.
		void $state.snapshot(form.values.editor);
		void [sample, locale];
		const wait = setTimeout(() => untrack(() => void show()), isShown ? 300 : 0);
		isShown = true;
		return () => clearTimeout(wait);
	});

	// ——— Actions ———

	let review = $state.raw<VariantReview>();
	let reviewing = $state(false);
	let checking = $state(false);
	const canReview = $derived(!newer && !saving && !checking && (dirty || !!stored.draft));
	/** Only a saved draft goes live, so what the review shows is what the site gets. */
	async function check(): Promise<VariantReview | undefined> {
		if (checking || !(await save())) return undefined;
		checking = true;
		const result = await api('GET', `${path}/review`);
		checking = false;
		if (!result.ok) {
			toast.error('Unable to check the changes', { description: result.message });
			return undefined;
		}
		form.refresh(result.data.current);
		form.errors = result.data.errors;
		return result.data;
	}
	async function openReview() {
		const next = await check();
		if (!next) return;
		review = next;
		reviewing = true;
	}

	let discarding = $state(false);
	async function discard() {
		const known = newer ?? stored;
		if (!known.draft || !known.live) return form.reset(known);
		const result = await api('DELETE', `${path}/draft`, { seen: known.seen });
		if (result.ok) return form.reset(result.data);
		const { current } = (result.details ?? {}) as { current?: EntryVersions };
		if (current) form.refresh(current);
		toast.error('The draft was not discarded', {
			description: current ? 'Someone changed it. Look at it again.' : result.message,
		});
	}

	let adding = $state<'variant' | 'copy'>();
	/** The new layout opens in place of this one. */
	async function add(what: 'variant' | 'copy') {
		if (!dirty || (await save())) adding = what;
	}
	let deletion = $state<DeleteTemplate>();
	let uses = $state<SectionUses>();
	$effect(() => () => form.dismissNotice());

	const openVariant = (next: string) =>
		void goto(next === DEFAULT ? `/admin/${area}/${handle}` : `?variant=${next}`);
</script>

<svelte:window onpagehide={lease?.onpagehide} />
<svelte:head><title>{view.title} · Snaga CMS</title></svelte:head>

{#snippet inputs()}
	<DraftInputs
		{form}
		fields={form.fields.filter(({ type }) => !(isVisual && type === 'visual_editor'))}
		{seesLibrary}
		{originLocale}
		{mayCreateTerms}
	/>
{/snippet}
{#snippet alerts()}
	{#if lease}<LeaseAlerts {lease} {form} {thing} />{/if}
	<DraftAlerts {form} {thing} />
{/snippet}
{#snippet settings()}
	<div class="flex flex-col gap-4">
		{#if isSection}<Badge class="text-brand-secondary">Shared definition</Badge>{/if}
		<Field id="template-variant" label={isSection ? 'Variant' : 'Layout variant'}>
			{#snippet children(control)}
				<Select
					{...control}
					value={variant}
					options={variants.map((one) => ({
						value: one.handle,
						label: one.handle === variant ? title : one.title,
					}))}
					onchange={openVariant}
				/>
			{/snippet}
		</Field>
		{#if isSection}
			<!-- Everything about Body is for templates. -->
		{:else if hasBody}
			<div>
				<p class="font-medium">Body slot</p>
				<p class="mt-1 text-muted-foreground">
					Authors edit only Body, in the Editor field of the entry. Everything around it stays
					fixed.
				</p>
			</div>
			{#if withoutEditor.length > 0}
				<Alert variant="warning">
					{withoutEditor.map(({ title }) => title).join(', ')}: the blueprint has no Visual Editor
					field, so Body stays empty there.
				</Alert>
			{/if}
		{:else}
			<Alert variant="warning" title="This layout has no Body">
				Entries would lose their content, so it cannot be published. Add Body from Add elements.
			</Alert>
		{/if}
		{#if sample}
			<Field id="template-sample" label="Shown with" hint="Only for this preview.">
				{#snippet children(control)}
					<SearchSelect
						{...control}
						value={sample ? idOf(sample) : ''}
						label={sample ? nameOf(sample) : ''}
						find={findSamples}
						onchoose={chooseSample}
						empty="No entry matches"
					/>
				{/snippet}
			</Field>
		{:else}
			<Alert variant="info">There is no entry to show it with. Create one to see the page.</Alert>
		{/if}
		{#if isSection}
			<div class="flex flex-col items-start gap-3 border-t pt-4">
				<p class="font-medium">
					{view.used > 0 ? `Used on ${count(view.used, 'page')}` : 'Not used on any page yet'}
				</p>
				<Button
					variant="outline"
					onclick={() =>
						uses?.ask({
							handle,
							title: view.title,
							...(!isDefault && { variant: { handle: variant, title } }),
						})}
				>
					View usage
				</Button>
				{#if may.edit}
					<Button variant="outline" onclick={() => void add('copy')}>
						Create independent copy
					</Button>
					<p class="text-muted-foreground">A copy starts with no linked pages.</p>
				{/if}
			</div>
		{:else}
			<div class="border-t pt-4">
				<Caption>
					{view.collections.map(({ title }) => title).join(', ')} · {count(
						view.used,
						'entry',
						'entries',
					)}
				</Caption>
				{#if view.isUnused}
					<p class="mt-2 text-muted-foreground">
						No collection uses this template yet. After publishing choose it in
						{#each view.collections as one (one.handle)}
							<a
								class="text-foreground underline underline-offset-4"
								href="/admin/{adminPath(one.handle)}?view=settings"
							>
								the settings of {one.title}
							</a>{/each}{view.collections.some((one) => one.handle === PAGES)
							? ' or in a page'
							: ''}.
					</p>
				{:else if !isPublished && !isDefault}
					<p class="mt-2 text-muted-foreground">
						{title} is a new variant. Existing entries keep their current layout.
					</p>
				{/if}
			</div>
		{/if}
	</div>
{/snippet}

<EditorShell
	{frame}
	{form}
	{structure}
	{shared}
	{sources}
	{thing}
	name={view.title}
	heading="{view.title} / {title}"
	mayDesign={may.edit}
	{seesLibrary}
	{originLocale}
	{mayCreateTerms}
	inspectorTitle={view.title}
	caption={sample &&
		`${view.title} / ${isSection ? sample.title : `${collectionOf(sample.collection)?.title} sample`}`}
	target={sample ? menu.on(target) : { href: undefined }}
	onretry={() => {
		target = undefined;
		void show();
	}}
	main={{
		id: 'main',
		tabindex: -1,
		class: 'outline-none',
		onfocusin: ({ target }) => {
			const control = target instanceof Element ? target.closest('[id^="field-"]') : null;
			const path = control?.id.slice('field-'.length);
			if (path && form.fieldAt(path)) frame.selected = path;
		},
	}}
>
	{#snippet header()}
		<EditorHeader
			{frame}
			{form}
			{shared}
			back={{ href: `/admin/${area}`, label: `Back to ${list}` }}
			{mayEdit}
			homeClass="max-2xl:hidden"
			chevronClass="max-2xl:hidden"
			crumbsClass="max-md:hidden"
		>
			{#snippet crumbs()}
				{isSection ? 'Shared' : list} / {view.title}{#if menu.opened}
					/ {menu.title}{/if}
			{/snippet}
			{#if sample && sample.locales.length > 1 && !menu.opened}
				<DropdownMenu class="w-56">
					{#snippet trigger(props)}
						<Button
							{...props}
							variant="ghost"
							aria-label="Locale of the preview: {localeName(locale)}"
						>
							<Globe aria-hidden="true" />
							{locale.toUpperCase()}
							<ChevronDown class="max-sm:hidden" aria-hidden="true" />
						</Button>
					{/snippet}
					{#each sample.locales as one (one)}
						<MenuItem onSelect={() => (wantedLocale = one)}>
							{localeName(one)}
						</MenuItem>
					{/each}
				</DropdownMenu>
			{/if}
			<PreviewMenu
				bind:open={frame.menuOpen}
				bind:previewing={frame.previewing}
				href={typeof target === 'object' ? target.href : undefined}
				liveAddress={undefined}
			/>
			{#if mayEdit && !menu.opened}
				<Button variant="outline" onclick={() => save()} disabled={!dirty || !!newer}>Save</Button>
				<Button onclick={openReview} disabled={!canReview}>Review</Button>
				<ActionsMenu label="More actions" variant="outline" contentClass="w-56">
					<MenuItem class="sm:hidden" disabled={!form.canUndo} onSelect={form.undo}>Undo</MenuItem>
					<MenuItem class="sm:hidden" disabled={!form.canRedo} onSelect={form.redo}>Redo</MenuItem>
					<MenuItem onSelect={() => void add('variant')}>Add variant</MenuItem>
					<MenuItem
						disabled={!(dirty || newer || (stored.draft && stored.live))}
						onSelect={() => (discarding = true)}
					>
						Discard draft
					</MenuItem>
					<MenuSeparator />
					<MenuItem
						danger={!isSection}
						onSelect={() =>
							(isSection ? uses : deletion)?.ask({
								handle,
								title: view.title,
								...(!isDefault && { variant: { handle: variant, title } }),
							})}
					>
						{isSection ? 'View usage' : isDefault ? 'Delete template' : 'Delete variant'}
					</MenuItem>
				</ActionsMenu>
			{/if}
		</EditorHeader>
	{/snippet}
	{#snippet footer()}
		{#if mayEdit}
			<div class="border-t p-3">
				<Button variant="outline" onclick={() => void add('variant')}>
					<Plus aria-hidden="true" />
					Add variant
				</Button>
			</div>
		{/if}
	{/snippet}
	{#snippet badges()}
		{#if stored.state}<StatusBadge status={stored.state} />{/if}
	{/snippet}
	{#snippet fields()}
		{@render alerts()}
		{@render inputs()}
	{/snippet}
	{#snippet aside()}
		<DraftPanels {form} />
		<section class="bg-card p-4 text-card-foreground" aria-labelledby="template-settings">
			<h2 id="template-settings" class="mb-4 text-lg font-semibold">{settingsTitle}</h2>
			{@render settings()}
		</section>
	{/snippet}
	{#snippet inspectorAlerts()}
		{#if lease}<LeaseAlerts {lease} {form} {thing} />{/if}
		{#if !frame.selected}<DraftAlerts {form} {thing} />{/if}
	{/snippet}
	{#snippet inspectorSettings()}
		<div class="flex flex-col gap-6">
			{@render inputs()}
			{@render templateSettings()}
		</div>
	{/snippet}
</EditorShell>

{#snippet templateSettings()}
	<section class="border-t pt-6" aria-labelledby="template-settings">
		<h3 id="template-settings" class="mb-4 text-base font-bold">{settingsTitle}</h3>
		{@render settings()}
	</section>
{/snippet}

{#if isVisual}<StructureDialogs {form} {structure} title={view.title} />{/if}
{#if review}
	<ReviewVariant
		bind:open={reviewing}
		template={view.title}
		{isSection}
		{title}
		{path}
		{review}
		labelOf={form.labelOf}
		onpublished={(current) => {
			form.refresh(current);
			reviewing = false;
			toast.success(`${isSection ? view.title : title} published`, {
				description: isSection ? 'Drafts of pages stay unpublished.' : 'No entry was published.',
			});
		}}
		oncheck={async () => (review = (await check()) ?? review)}
		onissue={(handle) => void form.focusField(handle)}
	/>
{/if}
{#if adding}
	<NewTemplate
		bind:open={() => true, (open) => !open && (adding = undefined)}
		{area}
		isCopy={adding === 'copy'}
		of={{ handle, title: view.title }}
	/>
{/if}
<SectionUses
	bind:this={uses}
	mayDelete={mayEdit}
	ondeleted={() => {
		gone = true;
		copies.write(undefined);
		void goto(isDefault ? '/admin/sections' : `/admin/sections/${handle}`);
	}}
/>
<DeleteTemplate
	bind:this={deletion}
	ondeleted={() => {
		gone = true;
		copies.write(undefined);
		void goto(isDefault ? '/admin/templates' : `/admin/templates/${handle}`);
	}}
/>
<AlertDialog
	bind:open={discarding}
	destructive
	title="Discard the draft?"
	description="Your edits are removed. {isPublished
		? 'The site keeps what it shows now.'
		: 'It goes back to its last saved draft.'}"
	confirm="Discard draft"
	onconfirm={() => void discard()}
/>
<!-- What waits for another editor stays in this browser and comes back with the next opening. -->
<LeaveGuard
	dirty={dirty && !gone && !menu.dirty && (mayEdit || !isKept)}
	{thing}
	onsave={mayEdit && !newer ? save : undefined}
	ondiscard={() => {
		gone = true;
		copies.write(undefined);
	}}
/>
