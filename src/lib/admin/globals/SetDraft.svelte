<script lang="ts">
	import { page } from '$app/state';
	import { onMount, type Snippet } from 'svelte';
	import { toast } from 'svelte-sonner';
	import type { EntryVersions } from '../../server/content/content-types.ts';
	import type { GlobalReview } from '../../server/globals/globals-types.ts';
	import { api } from '../api.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import { count } from '../format.ts';
	import { changesOf } from '../../merge.ts';
	import { setKinds, type SetArea } from './set-kinds.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import ApplySet from './ApplySet.svelte';

	/**
	 * A global set or a menu that a person edits: the header with Save draft and Review changes, and
	 * the dialogs behind them. `children` are the fields.
	 */
	interface Props {
		area: SetArea;
		form: DraftForm;
		handle: string;
		title: string;
		/** Shown while there is nothing more important to say. */
		note?: string;
		/** A dialog of the parent is open, so Ctrl+S waits. */
		busy?: boolean;
		stays?: (to: URL) => boolean;
		onapplied?: () => void;
		/** Buttons in front of Save draft. `discard` is undefined when there is nothing to discard. */
		actions?: Snippet<[discard: (() => void) | undefined]>;
		/** The person leaves without the edits. */
		ondiscard?: () => void;
		/** In place of the header of a page. */
		header?: Snippet<
			[{ save: () => void; review: () => void; maySave: boolean; mayReview: boolean }]
		>;
		children: Snippet;
	}
	let {
		area,
		form,
		handle,
		title,
		note = '',
		busy = false,
		stays,
		onapplied,
		actions,
		header,
		ondiscard,
		children,
	}: Props = $props();
	const kind = $derived(setKinds[area]);
	const path = $derived(`${area}/${handle}` as const);
	const { stored, dirty, newer, saving, locale } = $derived(form);

	/** One notification about the last change, gone together with the form it can act on. */
	const APPLIED = 'set-applied';
	let checking = $state(false);
	let discarding = $state(false);
	let reviewing = $state(false);
	let review = $state.raw<GlobalReview>();
	const canApply = $derived(!newer && !saving && !checking && (dirty || !!stored.draft));

	/** Only a saved draft is applied, so what the review shows is what goes live. */
	async function check(): Promise<GlobalReview | undefined> {
		if (checking || !(await form.save())) return undefined;
		checking = true;
		const result = await api('GET', `${path}/review?${new URLSearchParams({ locale })}`);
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
		if (next.errors.length > 0) {
			void form.focusField(next.errors[0]!.handle);
			return;
		}
		review = next;
		reviewing = true;
	}

	function applied(current: EntryVersions) {
		const before = stored.live;
		form.refresh(current);
		reviewing = false;
		onapplied?.();
		toast.success(`${title} updated`, {
			id: APPLIED,
			description: `${count(review?.pages.length ?? 0, 'live page')} can show the new values.`,
			duration: 10_000,
			...(before && {
				action: { label: 'Review previous', onClick: () => void reviewPrevious(before, current) },
			}),
		});
	}
	/** Puts the former values back into the draft. They go live only through another review. */
	async function reviewPrevious(before: EntryVersions['live'], after: EntryVersions) {
		if (newer) return;
		for (const field of Object.keys(changesOf(after.live ?? {}, before ?? {}))) {
			form.values[field] = before?.[field];
		}
		await openReview();
	}

	function askToDiscard() {
		if ((newer ?? stored).draft) discarding = true;
		else void discard();
	}
	async function discard() {
		const known = newer ?? stored;
		if (!known.draft) return form.reset(known);
		const result = await api('DELETE', `${path}/draft`, {
			locale,
			seen: known.seen,
		});
		if (result.ok) {
			form.reset(result.data);
			document.getElementById('main')?.focus();
			return;
		}
		const { current } = (result.details ?? {}) as { current?: EntryVersions };
		if (current) form.refresh(current);
		toast.error('The draft was not discarded', {
			description: current ? 'Someone changed it. Look at it again.' : result.message,
		});
	}

	// A link from the list of uses of a file names the field.
	onMount(() => {
		// Next to a page the address is about the page.
		if (!header) void form.focusField(page.url.searchParams.get('field') ?? undefined);
	});
	$effect(() => () => {
		form.dismissNotice();
		toast.dismiss(APPLIED);
	});
</script>

<svelte:window onkeydown={(event) => !busy && form.onkeydown(event)} />

{#if header}
	{@render header({
		save: () => void form.save(),
		review: () => void openReview(),
		maySave: dirty && !newer,
		mayReview: canApply,
	})}
{:else}
	<PageHeader {title} context={kind.section} back="/admin/{area}">
		<p class="self-center text-muted-foreground" role="status">{form.status || note}</p>
		{#if form.mayEdit}
			{@render actions?.(
				saving || checking || !(dirty || newer || stored.draft) ? undefined : askToDiscard,
			)}
			<Button variant="outline" disabled={!dirty || !!newer} onclick={() => form.save()}>
				Save draft
			</Button>
			<Button disabled={!canApply} onclick={openReview}>Review changes</Button>
		{/if}
	</PageHeader>
{/if}

{@render children()}

{#if review}
	<ApplySet
		{area}
		bind:open={reviewing}
		{title}
		{path}
		{locale}
		{review}
		names={form.names}
		onapplied={applied}
		oncheck={async () => (review = (await check()) ?? review)}
		onissue={(handle) => void form.focusField(handle)}
	/>
{/if}
<AlertDialog
	bind:open={discarding}
	destructive
	title="Discard the draft?"
	description="Your edits and the saved draft are removed. {stored.live
		? 'The site keeps what it shows now.'
		: 'There is nothing on the site to go back to.'}"
	confirm="Discard draft"
	onconfirm={() => void discard()}
/>
<LeaveGuard {dirty} thing={kind.thing} {stays} {ondiscard} />
