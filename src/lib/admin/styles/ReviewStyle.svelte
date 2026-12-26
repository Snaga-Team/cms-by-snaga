<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { onMount } from 'svelte';
	import { PAGE_BODY } from '../../composition.ts';
	import { toast } from 'svelte-sonner';
	import type { StyleReview } from '../../server/styles/style-impact.ts';
	import { count } from '../format.ts';
	import type { StyleEdit } from './shared-styles.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import StyleUses from './StyleUses.svelte';

	/** What a shared change reaches. Nothing is saved before the person agrees. */
	interface Props {
		edit: StyleEdit;
		/** `isDone`: it was saved or published. */
		onclose: (isDone: boolean) => void;
		/** As for `Dialog`. */
		inside?: HTMLElement | undefined;
	}
	let { edit, onclose, inside }: Props = $props();

	let review = $state.raw<StyleReview>();
	let busy = $state(false);
	let changed = $state(false);
	let showsUses = $state(false);
	async function look() {
		const next = await edit.review();
		if (next) review = next;
		else onclose(false);
	}
	onMount(() => void look());

	const list = new Intl.ListFormat('en');
	const reach = $derived.by(() => {
		if (!review) return '';
		const { pages, templates, sections, hidden, styles } = review.usage;
		const holders = (
			[
				[pages.length + hidden, 'page'],
				[templates.length, 'template'],
				[sections.length, 'shared section'],
				[styles.length, 'style'],
			] as const
		).filter(([number]) => number > 0);
		if (holders.length === 0) return '';
		const isOne = holders.length === 1 && holders[0]![0] === 1;
		return `${list.format(holders.map(([number, name]) => count(number, name)))} ${isOne ? 'uses' : 'use'}`;
	});
	/** Also those that have no element with it. */
	const isEverywhere = $derived(edit.kind === 'components' && edit.handle === PAGE_BODY);
	const isBlocked = $derived(!!review && review.errors.length > 0);
	const isSame = $derived(!!review && !review.isNew && review.changes.length === 0);
	/** For a plain text, where only a style is meant. */
	const thing = $derived(edit.kind === 'variables' ? 'variable' : 'style');

	async function run(what: 'save' | 'publish') {
		if (!review || busy) return;
		busy = true;
		const { title, seen } = review;
		if (what === 'save') {
			if (await edit.save()) {
				toast.success('Draft saved', { description: 'The site is unchanged.' });
				onclose(true);
			}
		} else {
			const outcome = await edit.publish(seen);
			if (outcome === 'done') {
				toast.success(`${title} published`, { description: 'Drafts of pages stay unpublished.' });
				onclose(true);
			} else if (outcome === 'changed') {
				await look();
				changed = true;
			}
		}
		busy = false;
	}
</script>

{#if review}
	<Dialog
		{inside}
		bind:open={() => true, (open) => !open && !busy && onclose(false)}
		title={isEverywhere ? 'Publish the look of all pages?' : `Publish ${review.title}?`}
		class="max-w-140"
	>
		<div class="flex flex-col gap-4" aria-live="polite">
			{#if changed}
				<Alert variant="info" title="Something changed after you looked">
					Nothing was published. This is how it looks now.
				</Alert>
			{/if}
			{#if isBlocked}
				<Alert title="It cannot go live yet">
					<ul>
						{#each review.errors as { message } (message)}<li>{message}</li>{/each}
					</ul>
				</Alert>
			{/if}
			{#if isEverywhere}
				<Alert variant="warning" title="Every page of the site has this style.">
					Live pages change at once. A draft stays a draft.
				</Alert>
			{:else if reach}
				<Alert variant="warning" title="{reach} this {thing}.">
					Live pages change at once. A draft stays a draft.
				</Alert>
			{:else}
				<p>Nothing that is saved uses it yet.</p>
			{/if}
			{#if review.changes.length > 0}
				<ul class="max-h-60 overflow-y-auto border" aria-label="Changes">
					{#each review.changes as { label, before, after } (label)}
						<li
							class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2 last:border-b-0"
						>
							<span class="min-w-0 flex-1">{label}</span>
							<span class="flex min-w-0 items-center gap-2 font-mono text-xs">
								<span class="wrap-anywhere text-muted-foreground">{before ?? 'Not set'}</span>
								<ArrowRight class="size-3.5 shrink-0" aria-label="becomes" />
								<span class="wrap-anywhere">{after ?? 'Not set'}</span>
							</span>
						</li>
					{/each}
				</ul>
			{:else if isSame}
				<p class="text-muted-foreground">It is the same as on the site.</p>
			{/if}
			{#if reach && !isEverywhere}
				<Button
					variant="outline"
					class="self-start"
					aria-expanded={showsUses}
					onclick={() => (showsUses = !showsUses)}
				>
					{showsUses ? 'Hide' : 'View'} affected pages
				</Button>
				{#if showsUses}<StyleUses usage={review.usage} />{/if}
			{/if}
		</div>
		{#snippet footer()}
			<Button variant="outline" disabled={busy} onclick={() => onclose(false)}>Cancel</Button>
			<Button variant="outline" disabled={busy || !edit.dirty} onclick={() => run('save')}>
				Save draft
			</Button>
			<Button disabled={busy || isBlocked || isSame} onclick={() => run('publish')}>
				Publish {thing}
			</Button>
		{/snippet}
	</Dialog>
{/if}
