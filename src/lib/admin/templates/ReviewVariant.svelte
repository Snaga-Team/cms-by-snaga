<script lang="ts">
	import type { VariantAddress } from '../../api-routes.ts';
	import { allBindings } from '../../bindings.ts';
	import { isComposition } from '../../composition.ts';
	import type { EntryVersions } from '../../server/content/content-types.ts';
	import type { VariantReview } from '../../server/templates/templates-types.ts';
	import type { SectionPage } from '../../server/templates/section-impact-types.ts';
	import { api } from '../api.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import PagesByLocale from '../ui/PagesByLocale.svelte';
	import SectionPages from './SectionPages.svelte';

	/** What the site shows after publishing a layout or a variant of a shared section. Nothing changes before the person agrees. */
	interface Props {
		open: boolean;
		/** Title of the template or of the shared section. */
		template: string;
		isSection: boolean;
		title: string;
		path: VariantAddress;
		review: VariantReview;
		/** Tells people where in the layout something is. */
		labelOf: (handle: string) => string;
		onpublished: (current: EntryVersions) => void;
		/** Looks again, because something changed. */
		oncheck: () => Promise<unknown>;
		/** Called after the dialog closed, to show the element with a problem. */
		onissue: (handle: string) => void;
	}
	let {
		open = $bindable(),
		template,
		isSection,
		title,
		path,
		review,
		labelOf,
		onpublished,
		oncheck,
		onissue,
	}: Props = $props();

	let busy = $state(false);
	let failure = $state('');
	/** The review is another one than the person opened. */
	let changed = $state(false);

	const list = new Intl.ListFormat('en');
	const { pages, drafts = [], hidden, keeping, isNew, errors, collections } = $derived(review);
	/** Every page that has the section, with what is only planned there. */
	const reached = $derived<SectionPage[]>([
		...pages.map((page) => ({ source: '', ...page, state: 'live' as const })),
		...drafts,
	]);
	const isBlocked = $derived(errors.length > 0);
	const users = $derived(list.format(collections));
	const links = $derived(
		isComposition(review.after.editor) ? allBindings(review.after.editor).length : 0,
	);

	async function publish() {
		if (busy || isBlocked) return;
		busy = true;
		failure = '';
		const result = await api('POST', `${path}/publish`, { seen: review.seen });
		if (result.ok) onpublished(result.data);
		else if (result.status === 409 || result.status === 422) {
			await oncheck();
			changed = true;
		} else failure = `${result.message} The site is unchanged.`;
		busy = false;
	}
</script>

<Dialog
	bind:open={() => open, (next) => !busy && (open = next)}
	title="Publish {isSection ? template : title}?"
	description={isSection
		? `${isNew ? 'Adds the variant' : 'Changes'} ${title}. The pages below show it.`
		: isNew
			? `Add this layout to ${template}${users && ` for ${users}`}.`
			: `Change this layout of ${template}${users && ` for ${users}`}.`}
	class="max-w-140"
	onCloseAutoFocus={(event) => {
		if (!isBlocked) return;
		event.preventDefault();
		onissue(errors[0]!.handle);
	}}
>
	<div class="flex flex-col gap-4" aria-live="polite">
		{#if changed}
			<Alert variant="info" title="Something changed after you looked">
				Nothing was published. This is how it looks now.
			</Alert>
		{/if}
		{#if failure}<Alert title="Not published">{failure}</Alert>{/if}
		{#if isBlocked}
			<Alert title="{isSection ? 'The section' : 'The layout'} cannot go live">
				<ul>
					{#each errors as { handle, message } (`${handle} ${message}`)}
						<li>{handle === 'editor' || !handle ? message : `${labelOf(handle)}: ${message}`}</li>
					{/each}
				</ul>
			</Alert>
			{#if isSection && hidden}<SectionPages pages={reached} />{/if}
		{:else if isSection}
			{#if reached.length > 0}
				<SectionPages pages={reached} />
				<Alert variant="warning" title="{pages.length} live · {count(drafts.length, 'draft')}">
					{pages.length > 0 ? 'Live pages change at once.' : 'No live page changes.'}
					{#if drafts.length > 0}Draft content will stay unpublished.{/if}
				</Alert>
			{:else}
				<p class="text-base font-semibold">No page shows it yet.</p>
			{/if}
			{#if keeping > 0}
				<p class="text-muted-foreground">
					{count(keeping, 'live page')}
					{keeping === 1 ? 'keeps another variant' : 'keep other variants'} of it.
				</p>
			{/if}
		{:else}
			{#if pages.length > 0 || hidden}
				<p class="text-base font-semibold">
					{count(pages.length, 'live page')}
					{pages.length === 1 ? 'changes' : 'change'} at once.
				</p>
				{#if pages.length > 0}<PagesByLocale {pages} />{/if}
				{#if hidden}<p>So do pages that you cannot open.</p>{/if}
			{:else}
				<p class="text-base font-semibold">No live page changes.</p>
			{/if}
			{#if keeping > 0}
				<p>
					{count(keeping, 'live page')}
					{keeping === 1 ? 'keeps its' : 'keep their'} layout.
				</p>
			{/if}
			<p class="text-muted-foreground">
				{#if links > 0}{count(links, 'property', 'properties')}
					{links === 1 ? 'stays' : 'stay'} connected to data.{/if}
				The Body slot keeps all blocks. No entry will be published.
			</p>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>
			{isBlocked ? 'Close' : 'Cancel'}
		</Button>
		{#if !isBlocked}
			<Button onclick={publish} disabled={busy}>
				{isSection
					? `Publish ${template.toLowerCase()}`
					: isNew
						? 'Publish variant'
						: 'Publish changes'}
			</Button>
		{/if}
	{/snippet}
</Dialog>
