<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import type { VariablesReview } from '../../server/styles/style-impact.ts';
	import type { StyleLibrary } from '../../server/styles/styles-types.ts';
	import { api } from '../api.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import StyleUses from './StyleUses.svelte';

	/** All drafts of variables go live together. */
	interface Props {
		inside: HTMLElement | undefined;
		/** With the new variables, if they were published. */
		onclose: (library?: StyleLibrary) => void;
	}
	let { inside, onclose }: Props = $props();

	let review = $state.raw<VariablesReview>();
	let busy = $state(false);
	let changed = $state(false);
	let showsUses = $state(false);
	async function look() {
		const result = await api('GET', 'styles/drafts');
		if (result.ok) review = result.data;
		else {
			toast.error('Unable to check the drafts', { description: result.message });
			onclose();
		}
	}
	onMount(() => void look());

	const problems = $derived([
		...(review?.errors ?? []).map(({ message }) => message),
		...(review?.variables ?? []).flatMap(({ title, errors }) =>
			errors.map(({ message }) => `${title}: ${message}`),
		),
	]);
	const number = $derived(review?.variables.length ?? 0);
	const reach = $derived.by(() => {
		if (!review) return 0;
		const { pages, templates, sections, styles, hidden } = review.usage;
		return pages.length + hidden + templates.length + sections.length + styles.length;
	});
	const places = $derived.by(() => {
		if (!review) return '';
		const { pages, templates, sections, styles, hidden } = review.usage;
		return new Intl.ListFormat('en').format(
			(
				[
					[pages.length + hidden, 'page'],
					[templates.length, 'template'],
					[sections.length, 'shared section'],
					[styles.length, 'style'],
				] as const
			).flatMap(([many, name]) => (many > 0 ? [count(many, name)] : [])),
		);
	});

	async function publish() {
		if (!review || busy) return;
		busy = true;
		const result = await api('POST', 'styles/drafts/publish', { seen: review.seen });
		if (result.ok) {
			toast.success(`${count(number, 'variable')} published`, {
				description: 'Drafts of pages stay unpublished.',
			});
			onclose(result.data);
		} else if ((result.details as { error?: string } | undefined)?.error === 'impact-changed') {
			await look();
			changed = true;
		} else {
			toast.error('Nothing was published', {
				description: result.errors[0]?.message ?? result.message,
			});
		}
		busy = false;
	}
</script>

{#if review}
	<Dialog
		{inside}
		bind:open={() => true, (open) => !open && !busy && onclose()}
		title={number > 0 ? `Publish ${count(number, 'variable')}?` : 'Nothing to publish'}
	>
		<div class="flex flex-col gap-4" aria-live="polite">
			{#if changed}
				<Alert variant="info" title="Something changed after you looked">
					Nothing was published. This is how it looks now.
				</Alert>
			{/if}
			{#if problems.length > 0}
				<Alert title="They cannot go live yet">
					<ul>
						{#each problems as problem, index (index)}<li>{problem}</li>{/each}
					</ul>
				</Alert>
			{/if}
			{#if review.held.length > 0}
				<Alert variant="warning" title="Someone else is editing. These stay drafts:">
					<ul>
						{#each review.held as { handle, title, editor } (handle)}
							<li>{title}, edited by {editor}</li>
						{/each}
					</ul>
				</Alert>
			{/if}
			{#if number > 0}
				{#if reach > 0}
					<Alert variant="warning" title="{places} {reach === 1 ? 'uses' : 'use'} these variables.">
						Live pages change at once. A draft stays a draft.
					</Alert>
				{:else}
					<p>Nothing that is saved uses them yet. The code of the site may.</p>
				{/if}
				<ul class="border" aria-label="Changes">
					{#each review.variables as { handle, title, group, changes } (handle)}
						<li class="border-b px-3 py-2 last:border-b-0">
							<p class="font-medium wrap-anywhere">{title}</p>
							{#each changes as { label, before, after } (label)}
								<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
									<span class="w-12 text-muted-foreground">{label}</span>
									<span class="flex min-w-0 items-center gap-2 font-mono text-xs">
										{@render value(before, group === 'colors' && label !== 'Name')}
										<ArrowRight class="size-3.5 shrink-0" aria-label="becomes" />
										{@render value(after, group === 'colors' && label !== 'Name')}
									</span>
								</div>
							{:else}
								<p class="mt-1 text-muted-foreground">It is the same as on the site.</p>
							{/each}
						</li>
					{/each}
				</ul>
				{#if reach > 0}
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
			{/if}
		</div>
		{#snippet footer()}
			<Button variant="outline" disabled={busy} onclick={() => onclose()}>Cancel</Button>
			<Button disabled={busy || number === 0 || problems.length > 0} onclick={publish}>
				Publish all
			</Button>
		{/snippet}
	</Dialog>
{/if}

{#snippet value(text: string | undefined, isColor: boolean)}
	{#if isColor && text}
		<span class="size-4 shrink-0 border" style:background-color={text} aria-hidden="true"></span>
	{/if}
	<span class="wrap-anywhere">{text ?? 'Not set'}</span>
{/snippet}
