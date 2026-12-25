<script lang="ts">
	import type { EntryVersions } from '../../server/content/content-types.ts';
	import type { GlobalReview } from '../../server/globals/globals-types.ts';
	import { api } from '../api.ts';
	import { count } from '../format.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import { showValue } from '../../merge.ts';
	import { setKinds, type SetArea } from './set-kinds.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import PagesByLocale from '../ui/PagesByLocale.svelte';

	interface Props {
		area: SetArea;
		open: boolean;
		title: string;
		path: `${SetArea}/${string}`;
		locale: string;
		review: GlobalReview;
		/** Of files and terms, by id. */
		names: Record<string, { name: string }>;
		onapplied: (current: EntryVersions) => void;
		/** Looks again, because something changed. */
		oncheck: () => Promise<unknown>;
		/** Called after the dialog closed, to show the field with a problem. */
		onissue: (handle: string) => void;
	}
	let {
		area,
		open = $bindable(),
		title,
		path,
		locale,
		review,
		names,
		onapplied,
		oncheck,
		onissue,
	}: Props = $props();

	const kind = $derived(setKinds[area]);
	let busy = $state(false);
	let failure = $state('');
	/** The review is another one than the person opened. */
	let changed = $state(false);
	$effect(() => {
		if (!open) return;
		failure = '';
		changed = false;
	});

	const list = new Intl.ListFormat('en');
	const namesOf = (locales: string[]) => list.format(locales.map(localeName));
	const { changes, pages, drafts, keeping, otherDrafts, hidden, errors } = $derived(review);
	const inheriting = $derived(review.locales.filter((other) => other !== locale));
	const isBlocked = $derived(errors.length > 0);

	async function apply() {
		if (busy || isBlocked) return;
		busy = true;
		failure = '';
		const result = await api('POST', `${path}/apply`, { locale, seen: review.seen });
		if (result.ok) onapplied(result.data);
		else if (result.status === 409 || result.status === 422) {
			await oncheck();
			changed = true;
		} else failure = `${result.message} The site is unchanged.`;
		busy = false;
	}
</script>

<Dialog
	bind:open={() => open, (next) => !busy && (open = next)}
	title={kind.publish(title)}
	description={changes.length > 0
		? `${list.format(changes.map(({ label }) => label))} ${changes.length === 1 ? 'changes' : 'change'} on the site.`
		: undefined}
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
			<Alert title="The draft cannot go live">
				<ul>
					{#each errors as { handle, message } (handle)}<li>{message}</li>{/each}
				</ul>
			</Alert>
		{:else if changes.length === 0}
			<p>The site already shows this. Publishing only removes the draft.</p>
		{:else}
			<dl class="flex max-h-60 flex-col gap-3 overflow-y-auto">
				{#each changes as { handle, label, before, after } (handle)}
					<div>
						<dt class={changes.length > 1 ? 'text-muted-foreground' : 'sr-only'}>{label}</dt>
						<dd class="font-medium wrap-anywhere whitespace-pre-wrap">
							{showValue(before, names)} <span aria-hidden="true">→</span><span class="sr-only">
								becomes
							</span>
							{showValue(after, names)}
						</dd>
					</div>
				{/each}
			</dl>
			{#if pages.length > 0}<PagesByLocale {pages} />{/if}
			{#if inheriting.length > 0 || keeping.length > 0}
				<p>
					{localeName(locale)}{#if inheriting.length > 0}, inherited by {namesOf(
							inheriting,
						)}{/if}{#if keeping.length > 0}{' · '}{namesOf(keeping)}
						{keeping.length === 1 ? 'keeps its' : 'keep their'} own values{/if}
				</p>
			{/if}
			<Alert
				variant="warning"
				title="{count(pages.length, 'live page')} can show this {kind.short}"
			>
				{#if hidden}<p>There are also pages that you cannot open.</p>{/if}
				{#if drafts > 0}
					<p>
						{count(drafts, 'page')} that {drafts === 1 ? 'is' : 'are'} not published yet will show the
						changes later.
					</p>
				{/if}
				{#if otherDrafts.length > 0}
					<p>
						The {namesOf(otherDrafts)}
						{otherDrafts.length === 1
							? `draft of this ${kind.short} stays a draft`
							: `drafts of this ${kind.short} stay drafts`}.
					</p>
				{/if}
			</Alert>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>
			{isBlocked ? 'Close' : 'Cancel'}
		</Button>
		{#if !isBlocked}<Button onclick={apply} disabled={busy}>Publish changes</Button>{/if}
	{/snippet}
</Dialog>
