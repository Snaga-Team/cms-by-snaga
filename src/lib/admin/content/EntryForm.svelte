<script lang="ts" module>
	/** The next form for the same entry, such as one in another locale, starts with the same choice. */
	let remembered: { path: string; selected: string | undefined } | undefined;
</script>

<script lang="ts">
	import type { EntryAddress } from '../../api-routes.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { adminPath, thingOf } from '../../admin-path.ts';
	import { SEO_TAB } from '../../field-types.ts';
	import type { Gaze } from '../../preview/messages.ts';
	import type { EntryView, PageSeo } from '../../server/content/content-types.ts';
	import type { PreviewAddress } from '../../server/visual/preview.ts';
	import type { ReviewView } from '../../server/content/review-types.ts';
	import { api } from '../api.ts';
	import { localeName } from './draft-form.svelte.ts';
	import { EditorView } from '../visual/editor-view.svelte.ts';
	import { isDemo } from '../demo.ts';
	import { getEditorView, setEditorView } from '../utilities/preferences.ts';
	import { Presence, type Place } from '../visual/presence.svelte.ts';
	import { firstNameOf, toneOf } from '../visual/presence.ts';
	import { SharedForm } from '../visual/shared-form.svelte.ts';
	import { SharedStyles } from '../styles/shared-styles.svelte.ts';
	import { Sources } from '../templates/sources.svelte.ts';
	import { Structure } from '../visual/structure.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import LocaleBadge from '../ui/LocaleBadge.svelte';
	import StatusBadge from '../ui/StatusBadge.svelte';
	import ChangeEntries from './ChangeEntries.svelte';
	import DeleteEntry from './DeleteEntry.svelte';
	import DraftFields from './DraftFields.svelte';
	import DraftPanels from './DraftPanels.svelte';
	import DraftSidebar from './DraftSidebar.svelte';
	import EditorHeader from '../visual/EditorHeader.svelte';
	import EditorShell from '../visual/EditorShell.svelte';
	import EntryLayout from './EntryLayout.svelte';
	import LayoutDialogs from '../templates/LayoutDialogs.svelte';
	import LocaleMenu from './LocaleMenu.svelte';
	import People from '../visual/People.svelte';
	import PageChecks from '../visual/PageChecks.svelte';
	import PreviewMenu from '../visual/PreviewMenu.svelte';
	import PublishEntry from './PublishEntry.svelte';
	import RestoreCopy from '../visual/RestoreCopy.svelte';
	import RequestReview from './RequestReview.svelte';
	import ReviewPanel from './ReviewPanel.svelte';
	import ShareLink from '../visual/ShareLink.svelte';
	import SharedAlerts from '../visual/SharedAlerts.svelte';
	import type { PreviewTarget } from '../visual/SitePreview.svelte';
	import UndoClash from '../visual/UndoClash.svelte';
	import StructureDialogs from '../visual/StructureDialogs.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import { initially } from '../initially.ts';

	/** The parent makes a new form for another entry or locale, so `view` is only the start. */
	let { view, path, onreload }: { view: EntryView; path: EntryAddress; onreload: () => void } =
		$props();
	const collectionHandle = $derived(path.split('/')[1]!);
	const thing = $derived(thingOf(collectionHandle));
	const { fields: blueprint, may, collection, seesLibrary, locale } = initially(() => view);
	const user = (page.data as { user: { id: string } }).user.id;
	const form = new SharedForm(
		initially(() => view),
		initially(() => path),
		user,
		{
			// Otherwise its control is not on the screen.
			reveal: (handle) => {
				if (isVisual) frame.selected = handle;
			},
			editMenu: (handle) => {
				// Without the page next to it the whole section is of more use.
				if (isVisual) frame.menu.open(handle, locale);
				else void goto(`/admin/navigation/${handle}?${new URLSearchParams({ locale })}`);
			},
		},
	);
	onDestroy(form.close);
	const { stored, newer, saving, dirty } = $derived(form);
	/** The shared copy is at hand, so an action takes the edits of everyone. */
	const online = $derived(form.ready && form.link === 'open');

	const title = $derived(
		[form.values.title, form.origin?.title].find(
			(t): t is string => typeof t === 'string' && t !== '',
		) ?? 'Untitled',
	);
	// A link from the list of uses of a file names the field.
	onMount(() => void form.focusField(page.url.searchParams.get('field') ?? undefined));

	let review = $state.raw(initially(() => view.review));
	let requesting = $state(false);
	let refreshing = $state(false);
	const outdated = $derived(review !== undefined && review.version !== stored.seen.draft);
	/** The reviewer is still there, so a newer draft goes to the same person. */
	const canRefresh = $derived(review?.status === 'pending' && review.reviewerCanDecide);
	const canRequest = $derived.by(() => {
		if (!online || newer || saving || refreshing || !(dirty || stored.draft)) return false;
		if (!review || dirty || outdated) return true;
		return review.status === 'changes' || !(review.status === 'approved' || canRefresh);
	});

	const requestLabel = $derived(canRefresh && canRequest ? 'Update request' : 'Request review');

	async function requestReview() {
		if (dirty && !(await form.save())) return;
		if (canRefresh) await refreshReview();
		else requesting = true;
	}

	/** Sends the saved draft to the same reviewer. The earlier decision ends. */
	async function refreshReview() {
		if (!review || refreshing) return;
		refreshing = true;
		const result = await api('POST', `${path}/refresh-review`, {
			locale,
			seen: stored.seen,
			id: review.id,
		});
		refreshing = false;
		if (result.ok) {
			review = result.data.review;
			toast.success('Review updated', { description: `${review.reviewer} sees the new version.` });
			return;
		}
		if ((result.details as { error?: string } | undefined)?.error === 'review-changed') {
			review = (result.details as { review?: ReviewView }).review;
		}
		toast.error('The review was not updated', { description: result.message });
	}

	let publishing = $state(false);
	const canPublish = $derived(online && !newer && (dirty || stored.draft !== undefined));

	/** Only a saved draft is published, so what the check shows is what goes live. */
	async function publish() {
		if (!dirty || (await form.save())) publishing = true;
	}

	let otherLocales = $state.raw(initially(() => view.locales));
	const locales = $derived(
		otherLocales.map((item) =>
			item.locale === locale
				? {
						locale,
						status: stored.state,
						seen: stored.seen,
						outdated: Object.keys(stored.outdated).length > 0,
						missing: form.todo.filter(({ state }) => state === 'Missing').length,
					}
				: item,
		),
	);
	/** Publishing the origin can make translations outdated. */
	async function refreshLocales() {
		if (otherLocales.length === 1) return;
		const result = await api('GET', `${path}?${new URLSearchParams({ locale })}`);
		if (result.ok) otherLocales = result.data.locales;
	}

	let checking = $state(false);
	/** The panel stands where the fields of the inspector are. */
	async function goToIssue(handle: string) {
		if (isVisual) checking = false;
		await tick();
		await form.focusField(handle);
	}
	async function closeChecks() {
		checking = false;
		await tick();
		document.getElementById('more-actions')?.focus();
	}
	let sharing = $state(false);

	let deletion: DeleteEntry;
	let gone = $state(false);
	let change: ChangeEntries;
	let restoring: RestoreCopy;
	const listAddress = $derived(`/admin/${adminPath(collectionHandle)}`);
	const self = $derived({
		key: path.split('/')[3]!,
		title,
		locales,
	});
	const mayUnpublish = $derived(may.publish && stored.live !== undefined);

	/** The field that a control belongs to, for those who watch. */
	function onfocus({ target }: FocusEvent) {
		const control = target instanceof Element ? target.closest('[id^="field-"]') : null;
		const path = control?.id.slice('field-'.length);
		const handle = path && form.fieldAt(path)?.handle;
		form.focus(path);
		// It stays chosen on the page after the focus has left the form.
		if (handle) frame.choose(path);
	}

	// ——— The page of the site ———

	const presence: Presence = new Presence({
		form,
		path: initially(() => path),
		here: (): Place => ({
			locale,
			view: frame.mode,
			selected: frame.selected,
			width: frame.canvas.lent,
			centre: gaze.centre,
		}),
		show: (place) => void show(place),
		open: (next) => void goto(`?${new URLSearchParams({ locale: next })}`, { replace: true }),
	});
	/** Only a page that the site can show, with elements in it. */
	const hasVisual =
		collection.route !== undefined && blueprint.some(({ type }) => type === 'visual_editor');
	const frame = new EditorView({
		mode: presence.start?.view ?? getEditorView(),
		selected: presence.start
			? presence.start.selected
			: remembered?.path === initially(() => path)
				? remembered.selected
				: undefined,
		hasVisual,
		focus: (selected) => form.focusField(selected),
		// The one of someone else is only shown.
		onchoose: () => presence.stop(),
		onmode: (next) => {
			presence.stop();
			setEditorView(next);
		},
	});
	const { menu, canvas } = frame;
	const { isSplit, isVisual, previewing, selected, menuOpen, seesPage } = $derived(frame);
	canvas.lent = presence.start?.width;
	canvas.onresize = () => presence.stop();
	$effect(() => {
		remembered = { path, selected };
	});

	// ——— Other people ———

	let shell = $state<EditorShell>();
	let gaze = $state.raw<Gaze>({});
	$effect(() => {
		const look = {
			view: isVisual ? 'visual' : isSplit ? 'split' : 'form',
			selected,
			following: presence.following?.id,
			...(!(isVisual || isSplit) && { width: undefined }),
		} as const;
		const now = (isVisual || isSplit) && !previewing ? gaze : {};
		untrack(() => form.present(look, now));
	});
	/** What someone else looks at, or what this person did before. The focus stays where it is. */
	async function show(place: Place) {
		frame.mode = place.view;
		canvas.lent = place.width;
		frame.selected = place.selected;
		await tick();
		if (place.centre !== undefined) shell?.look(place.centre);
		if (isVisual || place.selected === undefined) return;
		(await form.reveal(place.selected))?.scrollIntoView({ block: 'center' });
	}
	$effect(() => {
		const { centre } = presence;
		// The page can become higher after it has shown something new.
		void canvas.shown;
		if (centre !== undefined && (isVisual || isSplit)) untrack(() => shell?.look(centre));
	});
	function jump(next: string, handle: string) {
		presence.stop();
		if (next === locale) return void form.focusField(handle);
		void goto(`?${new URLSearchParams({ locale: next, field: handle })}`);
	}
	/** The page is asked for again when a shared style on it changes. */
	const shared = new SharedStyles(user, () => void locate());
	onDestroy(shared.close);
	$effect(() => {
		if (isVisual && may.design) untrack(() => void shared.load());
	});
	const structure = new Structure(
		form,
		initially(() => path),
		user,
		may.design,
		frame.choose,
	);
	const sources = new Sources({
		collections: [{ title: collection.title, fields: blueprint }],
		values: () => form.shown,
		files: () => form.files,
		locale,
		originLocale: initially(() => view.originLocale),
		// The fields are in this very form.
		entryHref: () => undefined,
	});
	let target = $state.raw<PreviewTarget>();
	let shownCopy = -1;
	/** Any edit can change the address, so it is asked for together with every refresh. */
	async function locate(copy = form.synced) {
		const query = new URLSearchParams({ locale });
		const result = await api('GET', `${path}/preview?${query}`);
		if (copy < shownCopy) return;
		shownCopy = copy;
		if (result.ok) target = result.data;
		// Without a connection the page stays as it is, and the next answer refreshes it.
		else target ??= 'unavailable';
	}
	$effect(() => {
		const copy = form.synced;
		if (seesPage || menuOpen) untrack(() => void locate(copy));
	});

	let seo = $state.raw<PageSeo>();
	let shownSeo = -1;
	/** Without a text of its own the page follows its other fields and the settings of the site. */
	async function describe(copy: number) {
		const result = await api('GET', `${path}/seo?${new URLSearchParams({ locale })}`);
		if (!result.ok || copy < shownSeo) return;
		shownSeo = copy;
		seo = result.data;
	}
	$effect(() => {
		const copy = form.synced;
		if (form.tab === SEO_TAB) untrack(() => void describe(copy));
	});

	/** What is left of this translation. For the origin, the list of the languages. */
	async function manageTranslations() {
		frame.previewing = false;
		if (!form.isTranslation && isVisual) frame.setView('form');
		frame.selected = undefined;
		await tick();
		document.getElementById(form.isTranslation ? 'translation' : 'localization')?.focus();
	}
</script>

<svelte:head><title>{title} · Snaga CMS</title></svelte:head>

<EditorShell
	bind:this={shell}
	{frame}
	{form}
	{structure}
	{shared}
	{sources}
	{thing}
	name={title}
	heading={title}
	mayDesign={may.design}
	hasTools={may.design}
	{seesLibrary}
	originLocale={view.originLocale}
	mayCreateTerms={view.mayCreateTerms}
	inspectorTitle="Entry settings"
	panel={checking && !menu.opened ? checksPane : undefined}
	target={menu.on(target)}
	ongaze={(width, next) => {
		gaze = next;
		form.present({ width });
	}}
	onretry={() => {
		target = undefined;
		void locate();
	}}
	main={{ onfocusin: onfocus, onfocusout: () => form.focus(undefined) }}
>
	{#snippet header()}
		<EditorHeader
			{frame}
			{form}
			{shared}
			back={{ href: listAddress, label: `Back to ${collection.title}` }}
			mayEdit={may.edit}
			class={isVisual ? 'max-xl:gap-1.5 max-xl:px-3' : undefined}
			homeClass={isVisual ? 'max-2xl:hidden' : 'max-sm:hidden'}
			chevronClass={isVisual ? 'max-2xl:hidden' : 'max-md:hidden'}
			crumbsClass={isVisual ? 'max-xl:hidden' : 'max-md:hidden'}
		>
			{#snippet crumbs()}
				{#if menu.opened}{title} / {menu.title}{:else}{collection.title} / {collection.blueprint}{/if}
			{/snippet}
			{#if !isDemo()}<People {form} {presence} onjump={jump} />{/if}
			<LocaleMenu
				{locale}
				originLocale={view.originLocale}
				{locales}
				overlay={isVisual && form.isTranslation ? canvas.overlay : undefined}
				onoverlay={(overlay) => canvas.set({ overlay })}
				onmanage={() => void manageTranslations()}
			/>
			<PreviewMenu
				bind:open={frame.menuOpen}
				bind:previewing={frame.previewing}
				href={typeof target === 'object' ? target.href : undefined}
				liveAddress={stored.liveAddress}
				onshare={may.edit && stored.state && collection.route !== undefined
					? () => (sharing = true)
					: undefined}
			/>
			{#if !menu.opened}
				{#if may.edit}
					<Button variant="outline" onclick={() => form.save()} disabled={!online || !!newer}>
						<span>
							Save<span class={isVisual ? 'max-xl:sr-only' : 'max-sm:sr-only'}>&nbsp;draft</span>
						</span>
					</Button>
				{/if}
				{#if may.publish}
					<Button onclick={publish} disabled={!canPublish || saving}>
						<span>
							Publish{#if stored.live}<span class={isVisual ? 'max-xl:hidden' : 'max-sm:hidden'}>
									&nbsp;changes
								</span>{/if}
						</span>
					</Button>
				{:else if may.edit}
					<Button onclick={requestReview} disabled={!canRequest}>{requestLabel}</Button>
				{/if}
				{#if may.edit || may.remove || mayUnpublish}
					<ActionsMenu label="More actions" variant="outline" id="more-actions" contentClass="w-56">
						{#if may.edit}
							<MenuItem class="sm:hidden" disabled={!form.canUndo} onSelect={form.undo}>
								Undo
							</MenuItem>
							<MenuItem class="sm:hidden" disabled={!form.canRedo} onSelect={form.redo}>
								Redo
							</MenuItem>
							<MenuItem disabled={!online || previewing} onSelect={() => (checking = true)}>
								Page checks
							</MenuItem>
							<MenuItem disabled={!form.canUndo} onSelect={form.discardMine}>
								Discard my changes
							</MenuItem>
							{#if stored.draft}
								<MenuItem
									disabled={!online || !dirty || !!newer}
									onSelect={() => restoring.ask('draft')}
								>
									Restore saved draft
								</MenuItem>
							{/if}
							{#if stored.live && (stored.draft || dirty)}
								<MenuItem disabled={!online || !!newer} onSelect={() => restoring.ask('live')}>
									Restore published version
								</MenuItem>
							{/if}
						{/if}
						{#if mayUnpublish}
							<!-- The form opens again after it, so nothing unsaved may be left. -->
							<MenuItem
								disabled={!online || dirty || saving || !!newer}
								onSelect={() => change.ask('unpublish', [self])}
							>
								Unpublish
							</MenuItem>
						{/if}
						{#if may.remove}
							<MenuItem
								danger
								onSelect={() =>
									deletion.ask({
										collection: collectionHandle,
										nested: view.place?.nested,
										...self,
									})}
							>
								Delete {thing}
							</MenuItem>
						{/if}
					</ActionsMenu>
				{/if}
			{/if}
		</EditorHeader>
	{/snippet}
	{#snippet badges()}
		<div class="flex flex-wrap gap-2">
			{#if stored.state}
				{#if review?.status === 'pending'}<StatusBadge status={stored.state} inReview />{/if}
				<StatusBadge status={stored.state} />
			{/if}
		</div>
	{/snippet}
	{#snippet fields()}
		<SharedAlerts {form} {thing} />
		<DraftFields
			{form}
			{thing}
			hasSidebar
			{seesLibrary}
			originLocale={view.originLocale}
			mayCreateTerms={view.mayCreateTerms}
			{seo}
		/>
	{/snippet}
	{#snippet aside()}
		{#if checking}{@render checks()}{/if}
		<DraftPanels {form}>
			{#if review}
				<ReviewPanel
					{review}
					{path}
					{locale}
					fields={blueprint}
					{stored}
					names={form.names}
					onreview={(next) => {
						review = next;
						// The panel with the pressed button is gone.
						if (!next) document.getElementById('publishing')?.focus();
					}}
				/>
			{/if}
		</DraftPanels>
		<DraftSidebar
			{form}
			{seesLibrary}
			originLocale={view.originLocale}
			mayCreateTerms={view.mayCreateTerms}
		/>
		<section class="bg-card p-4 text-card-foreground" aria-labelledby="publishing">
			<h2 id="publishing" class="text-lg font-semibold" tabindex="-1">Publishing</h2>
			<div class="mt-4 flex min-h-8 items-center justify-between gap-4">
				<span class="text-muted-foreground">Status</span>
				{#if stored.state}<StatusBadge status={stored.state} />{:else}Missing{/if}
			</div>
			{#if view.layouts}
				<EntryLayout {form} layouts={view.layouts} {thing} />
			{/if}
			{#if stored.liveAddress}
				<Button
					variant="outline"
					class="mt-3 w-full"
					href={stored.liveAddress}
					target="_blank"
					data-sveltekit-reload
				>
					View on site
					<ArrowUpRight aria-hidden="true" />
				</Button>
			{/if}
			{#if may.publish && may.edit}
				<Button
					variant="outline"
					class="mt-3 w-full"
					onclick={requestReview}
					disabled={!canRequest}
				>
					{requestLabel}
				</Button>
			{/if}
			<Caption as="h3" tracked class="mt-6 outline-none" id="localization" tabindex={-1}>
				Localization
			</Caption>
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
		</section>
	{/snippet}
	{#snippet inspectorAlerts()}<SharedAlerts {form} {thing} />{/snippet}
	{#snippet inspectorSettings()}
		<DraftFields
			{form}
			{thing}
			hasSidebar={false}
			{seesLibrary}
			{seo}
			originLocale={view.originLocale}
			mayCreateTerms={view.mayCreateTerms}
		/>
		{#if view.layouts}
			<section class="mt-8 border-t pt-6" aria-labelledby="layout">
				<h3 id="layout" class="text-base font-bold">Template</h3>
				<EntryLayout {form} layouts={view.layouts} {thing} />
			</section>
		{/if}
	{/snippet}
	{#snippet overlay()}
		{#if presence.following}
			<!-- Someone else moves the page now, and it has to be seen at any moment. -->
			<div
				class={[
					'pointer-events-none absolute inset-0 z-20 outline-2 -outline-offset-2',
					toneOf(presence.following.id).line,
				]}
			>
				<p
					class={[
						'pointer-events-auto absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 py-1 pr-1 pl-3',
						toneOf(presence.following.id).face,
					]}
				>
					<span role="status">Following {firstNameOf(presence.following.name)}</span>
					<Button variant="outline" size="sm" onclick={() => presence.stop()}>
						<span class="text-foreground">Stop</span>
					</Button>
				</p>
			</div>
		{/if}
	{/snippet}
</EditorShell>

{#snippet checksPane()}
	<aside
		class="grid shrink-0 border-l"
		style:width="{canvas.inspector}px"
		aria-label="Page checks"
		inert={previewing}
	>
		{@render checks()}
	</aside>
{/snippet}
{#snippet checks()}
	<PageChecks
		{form}
		{path}
		{locales}
		onsync={form.sync}
		hasPage={collection.route !== undefined}
		onissue={(handle) => void goToIssue(handle)}
		onclose={() => void closeChecks()}
	/>
{/snippet}
<UndoClash {form} />
{#if sharing}
	<ShareLink bind:open={sharing} {path} {locale} {title} {dirty} />
{/if}
{#if isVisual}
	<StructureDialogs {form} {structure} {title} />
	<LayoutDialogs {form} {structure} originLocale={view.originLocale} />
{/if}
{#if may.publish}
	<PublishEntry
		bind:open={publishing}
		{path}
		{locale}
		originLocale={view.originLocale}
		drafts={locales
			.filter((item) => item.locale !== locale && item.seen.draft !== undefined)
			.map((item) => item.locale)}
		labelOf={form.labelOf}
		fields={blueprint}
		{stored}
		{review}
		onrefresh={form.refresh}
		onpublished={(done) => {
			if (done.includes(locale)) review = undefined;
			void refreshLocales();
		}}
		onrefreshreview={refreshReview}
		onissue={(handle) => void goToIssue(handle)}
		onerrors={(found) => (form.errors = found)}
	/>
{/if}
{#if requesting}
	<RequestReview
		bind:open={requesting}
		{path}
		{locale}
		{title}
		{stored}
		onreview={(next) => (review = next)}
	/>
{/if}
<ChangeEntries
	bind:this={change}
	collection={collectionHandle}
	hasPages={collection.route !== undefined}
	publishIn={may.publish ? [locale] : []}
	ondone={(keys) => {
		if (keys.length > 0) onreload();
	}}
/>
<DeleteEntry
	bind:this={deletion}
	hasPages={collection.route !== undefined}
	{dirty}
	ondeleted={() => {
		gone = true;
		void goto(listAddress);
	}}
/>
<RestoreCopy bind:this={restoring} {form} />
<!-- With a connection the edits are on the server already, or a moment away from it. -->
<LeaveGuard
	dirty={form.unsynced > 0 && form.link !== 'open' && !gone && !menu.dirty}
	{thing}
	title="Leave editor?"
	description="{form.unsynced === 1
		? 'One change has'
		: `${form.unsynced} changes have`} not synced. Your local copy is available on this device."
	confirm="Save and leave"
/>
