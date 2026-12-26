<script lang="ts">
	import type { EntryAddress } from '../../api-routes.ts';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Check from '@lucide/svelte/icons/check';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { thingOf } from '../../admin-path.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import type { EntryReview, EntryVersions } from '../../server/content/content-types.ts';
	import type { ReviewView } from '../../server/content/review-types.ts';
	import { api, type FieldError } from '../api.ts';
	import { changesOf, type Values } from '../../merge.ts';
	import { localeName } from './draft-form.svelte.ts';
	import { count, showAddress } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Switch from '../ui/Switch.svelte';
	import RedirectOption from '../seo/RedirectOption.svelte';

	interface Props {
		open: boolean;
		path: EntryAddress;
		locale: string;
		originLocale: string;
		/** Other languages with a draft. Those that the person may not publish are left out. */
		drafts: string[];
		fields: Field[];
		/** What the form shows. Only this version is published. */
		stored: EntryVersions;
		review: ReviewView | undefined;
		onrefresh: (current: EntryVersions) => void;
		/** Languages that have just gone live. */
		onpublished: (locales: string[]) => void;
		labelOf: (handle: string) => string;
		/** Sends the newer draft to the reviewer. */
		onrefreshreview: () => void;
		/** Called after the dialog closed, to show the field with a problem. */
		onissue: (handle: string) => void;
		onerrors: (errors: FieldError[]) => void;
	}
	let {
		open = $bindable(),
		path,
		locale,
		originLocale,
		drafts,
		fields,
		stored,
		review,
		onrefresh,
		onpublished,
		labelOf,
		onrefreshreview,
		onissue,
		onerrors,
	}: Props = $props();

	/** `outdated`: approved, but the draft changed since. */
	type Step = 'outdated' | 'checking' | 'blocked' | 'ready' | 'publishing' | 'done';
	let step = $state<Step>('checking');
	let errors = $state.raw<FieldError[]>([]);
	let warnings = $state.raw<EntryReview['warnings']>([]);
	/** What moves with this language. */
	let moves = $state.raw<Pick<EntryReview, 'moved' | 'movedTotal'>>();
	let redirect = $state(true);
	/** What the check found in the other languages. */
	let others = $state.raw<{ locale: string; review: EntryReview }[]>([]);
	const chosen = new SvelteSet<string>();
	let published = $state.raw<string[]>([]);
	let failure = $state('');
	/** The entry changed on the disk after the form was opened. */
	let changed = $state(false);
	let issue: string | undefined;

	const live = $derived(stored.live !== undefined);
	const namesOf = (before: Values, after: Values) =>
		Object.keys(changesOf(before, after)).map(
			(handle) => fields.find((field) => field.handle === handle)?.label ?? handle,
		);
	const edited = $derived(namesOf(stored.live ?? {}, stored.draft ?? stored.live ?? {}));
	/** Made after the version that was reviewed. */
	const later = $derived(review ? namesOf(review.data, stored.draft ?? stored.live ?? {}) : []);
	const title = $derived(
		step === 'done'
			? 'Published'
			: step === 'outdated'
				? 'Publish the reviewed version?'
				: step === 'blocked'
					? 'Publishing is blocked'
					: live
						? 'Publish changes'
						: `Publish ${thingOf(path.split('/')[1]!)}`,
	);

	/** Set when the version that goes live is the approved one, not the draft. */
	let reviewedOnly = $state(false);
	const sameFiles = (a: EntryVersions, b: EntryVersions) =>
		a.seen.live === b.seen.live && a.seen.draft === b.seen.draft;

	async function check() {
		step = 'checking';
		failure = '';
		const ask = (locale: string) => api('GET', `${path}/review?${new URLSearchParams({ locale })}`);
		const [result, ...found] = await Promise.all([ask(locale), ...drafts.map(ask)]);
		if (!result.ok) {
			failure = result.message;
			return;
		}
		if (!sameFiles(result.data.current, stored)) {
			changed = true;
			onrefresh(result.data.current);
		}
		// No answer for a language without the right to publish it.
		others = drafts.flatMap((locale, index) => {
			const one = found[index]!;
			return one.ok && one.data.current.draft ? { locale, review: one.data } : [];
		});
		({ errors, warnings } = result.data);
		moves = result.data;
		onerrors(errors);
		step = errors.length > 0 ? 'blocked' : 'ready';
		if (errors.length > 0) chosen.delete(locale);
		for (const other of others) if (other.review.errors.length > 0) chosen.delete(other.locale);
	}

	async function publishReviewed() {
		step = 'publishing';
		failure = '';
		const result = await api('POST', `${path}/publish-reviewed`, {
			locale,
			seen: stored.seen,
		});
		if (result.ok) {
			reviewedOnly = true;
			onrefresh(result.data);
			published = [locale];
			onpublished(published);
			step = 'done';
			return;
		}
		if (result.status === 409) {
			failure = 'The entry or its review changed. Close this and reload the page.';
		} else {
			failure = result.errors.map(({ message }) => message).join('. ') || result.message;
		}
		step = 'outdated';
	}

	/** One language after another, the origin first: translations take its values. */
	async function publish() {
		step = 'publishing';
		failure = '';
		const done: string[] = [];
		const order = [...chosen].sort(
			(a, b) => Number(b === originLocale) - Number(a === originLocale),
		);
		let problem = '';
		for (const one of order) {
			const current =
				one === locale ? stored : others.find((other) => other.locale === one)?.review.current;
			if (!current) continue;
			const result = await api('POST', `${path}/publish`, {
				locale: one,
				seen: current.seen,
				redirect,
			});
			if (result.ok) {
				done.push(one);
				chosen.delete(one);
				if (one === locale) onrefresh(result.data);
				continue;
			}
			const isChanged = result.status === 409 || result.status === 422;
			// The new check says what is wrong with the only one.
			if (!isChanged || order.length > 1) {
				const reason = isChanged ? 'It changed after the check' : result.message;
				problem = order.length > 1 ? `${localeName(one)}: ${reason}` : reason;
			}
			break;
		}
		if (done.length > 0) onpublished(done);
		if (done.length === order.length) {
			published = done;
			step = 'done';
			return;
		}
		// Something changed after the check: check again and show the new state.
		await check();
		if (done.length > 0) problem += `. Published: ${done.map(localeName).join(', ')}`;
		if (!failure) failure = problem;
	}
	/** The current one and the others, in the order of the switches. */
	const rows = $derived([
		{ locale, errors: errors.length, warnings: warnings.length, isUnapproved: false },
		...others.map(({ locale, review }) => ({
			locale,
			errors: review.errors.length,
			warnings: review.warnings.length,
			isUnapproved: review.isUnapproved,
		})),
	]);
	const stateOf = ({ errors, warnings, isUnapproved }: (typeof rows)[number]) =>
		errors > 0
			? count(errors, 'error')
			: [warnings > 0 && count(warnings, 'warning'), isUnapproved && 'not approved']
					.filter(Boolean)
					.join(', ') || 'Ready';
	const moving = $derived(
		[
			{ locale, review: moves },
			...others.map(({ locale, review }) => ({ locale, review })),
		].flatMap(({ locale, review }) => (review && chosen.has(locale) ? [review] : [])),
	);
	const movedTotal = $derived(moving.reduce((sum, { movedTotal }) => sum + movedTotal, 0));
	const movedPages = $derived(moving.flatMap(({ moved }) => moved));
	function goTo(handle: string | undefined) {
		issue = handle;
		open = false;
	}

	$effect(() => {
		if (!open) return;
		changed = false;
		issue = undefined;
		// Only opening starts a check, not a change of what it reads.
		untrack(() => {
			failure = '';
			reviewedOnly = false;
			redirect = true;
			others = [];
			chosen.clear();
			chosen.add(locale);
			if (review?.status === 'approved' && review.version !== stored.seen.draft) step = 'outdated';
			else void check();
		});
	});
</script>

{#snippet languages()}
	{#if others.length > 0}
		<fieldset>
			<legend class="mb-2 font-medium">Languages with a draft</legend>
			<ul class="border">
				{#each rows as row (row.locale)}
					<li class="not-last:border-b">
						<label class="flex min-h-11 cursor-pointer items-center justify-between gap-4 px-3">
							<span>{localeName(row.locale)} · {stateOf(row)}</span>
							<Switch
								disabled={row.errors > 0 || step === 'publishing'}
								checked={chosen.has(row.locale)}
								onCheckedChange={(on) => (on ? chosen.add(row.locale) : chosen.delete(row.locale))}
							/>
						</label>
					</li>
				{/each}
			</ul>
		</fieldset>
	{/if}
{/snippet}

<Dialog
	bind:open
	{title}
	onCloseAutoFocus={(event) => {
		if (!issue) return;
		event.preventDefault();
		onissue(issue);
	}}
>
	<div class="flex flex-col gap-4" aria-live="polite">
		{#if changed && step !== 'done'}
			<Alert variant="info" title="The file changed on disk">
				The form now shows the new version. Look at it before you publish.
			</Alert>
		{/if}
		{#if failure}
			<Alert title={step === 'checking' ? 'Unable to check the entry' : 'Not published'}>
				{failure}
				{#if step !== 'checking' && live}The published version is still live.{/if}
			</Alert>
		{/if}

		{#if step === 'done'}
			<p class="flex items-center gap-2">
				<Check class="size-4 shrink-0" aria-hidden="true" />
				{published.length === 1
					? `The ${localeName(published[0]!)} version is live.`
					: `${published.map(localeName).join(', ')} are live.`}
			</p>
			{#if reviewedOnly}<p>The later edits are still a draft.</p>{/if}
		{:else if step === 'outdated'}
			<Alert variant="warning" title="The draft changed after the review">
				Only the earlier version has been approved by {review?.reviewer}. The later edits stay as a
				draft.
			</Alert>
			{#if later.length > 0}<p>Changed since the review: {later.join(', ')}</p>{/if}
		{:else if step === 'blocked'}
			<Alert>
				{count(errors.length, 'problem')} to fix.
				{#if live}The published version is still live.{/if}
			</Alert>
			<ul class="flex flex-col gap-3">
				{#each errors as { handle, message }, index (index)}
					<li>
						<Caption tracked>
							{labelOf(handle)}
						</Caption>
						<button
							type="button"
							class="cursor-pointer text-left wrap-anywhere underline-offset-4 hover:underline"
							onclick={() => goTo(handle)}
						>
							{message}
						</button>
					</li>
				{/each}
			</ul>
			{@render languages()}
		{:else if step === 'checking'}
			{#if !failure}
				<p class="sr-only">Checking the entry</p>
				<Skeleton class="w-60" />
				<Skeleton class="w-40" />
			{/if}
		{:else}
			{#if review && review.status !== 'approved'}
				<Alert variant="warning">
					{review.status === 'pending'
						? `${review.reviewer} has not reviewed this entry yet.`
						: `${review.reviewer} requested changes.`}
				</Alert>
			{/if}
			<dl class="grid grid-cols-[8rem_minmax(0,1fr)] gap-y-3">
				<dt class="text-muted-foreground">Locale</dt>
				<dd>{localeName(locale)}</dd>
				<dt class="text-muted-foreground">Checks</dt>
				<dd>
					{warnings.length > 0 ? count(warnings.length, 'warning') : 'No problems found'}
				</dd>
				<dt class="text-muted-foreground">{live ? 'Changes' : 'Fields'}</dt>
				<dd>{edited.length > 0 ? `${edited.length}: ${edited.join(', ')}` : 'None'}</dd>
			</dl>
			{#if warnings.length > 0}
				<Alert variant="warning">
					<ul class="flex flex-col gap-1">
						{#each warnings as { path, message }, index (index)}
							<li>
								<button
									type="button"
									class="cursor-pointer text-left wrap-anywhere underline-offset-4 hover:underline"
									onclick={() => goTo(path)}
								>
									{message}
								</button>
							</li>
						{/each}
					</ul>
				</Alert>
			{/if}
			{@render languages()}
			{#if movedTotal > 0}
				{const [first] = $derived(movedPages)}
				<RedirectOption
					id="publish-redirect"
					bind:checked={redirect}
					disabled={step === 'publishing'}
					label={movedTotal === 1
						? 'Redirect the previous URL to the new address'
						: `Redirect ${movedTotal} previous URLs to the new addresses`}
					note={first
						? `301 · ${showAddress(first.from)} → ${showAddress(first.to)}${movedTotal > 1 ? ` and ${movedTotal - 1} more` : ''}`
						: undefined}
				/>
			{/if}
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>
			{step === 'done' || step === 'blocked' ? 'Close' : 'Cancel'}
		</Button>
		{#if step === 'done'}
			{#if stored.liveAddress}
				<Button href={stored.liveAddress} target="_blank" data-sveltekit-reload>
					View on site
					<ArrowUpRight aria-hidden="true" />
				</Button>
			{/if}
		{:else if step === 'outdated'}
			<Button
				variant="outline"
				onclick={() => {
					open = false;
					onrefreshreview();
				}}
			>
				Refresh review
			</Button>
			<Button onclick={publishReviewed}>Publish reviewed version</Button>
		{:else if step === 'blocked'}
			{#if chosen.size > 0}
				<Button variant="outline" onclick={publish}>Publish {chosen.size}</Button>
			{/if}
			<Button onclick={() => goTo(errors[0]?.handle)}>Go to issue</Button>
		{:else if step === 'checking' && failure}
			<Button onclick={check}>Check again</Button>
		{:else}
			<Button onclick={publish} disabled={step !== 'ready' || chosen.size === 0}>
				{failure
					? 'Publish again'
					: !chosen.has(locale) || chosen.size > 1
						? `Publish ${chosen.size}`
						: live
							? 'Publish changes'
							: 'Publish'}
			</Button>
		{/if}
	{/snippet}
</Dialog>
