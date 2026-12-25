<script lang="ts">
	import type { EntryAddress } from '../../api-routes.ts';
	import { toast } from 'svelte-sonner';
	import type { Field as BlueprintField } from '../../server/blueprints/blueprint-schema.ts';
	import type { EntryVersions } from '../../server/content/content-types.ts';
	import type { ReviewView } from '../../server/content/review-types.ts';
	import { api } from '../api.ts';
	import { formatAgo } from '../format.ts';
	import { changesOf, showValue } from '../../merge.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Textarea from '../ui/Textarea.svelte';

	interface Props {
		review: ReviewView;
		path: EntryAddress;
		locale: string;
		fields: BlueprintField[];
		stored: EntryVersions;
		/** Of files and terms, by id. */
		names: Record<string, { name: string }>;
		onreview: (review: ReviewView | undefined) => void;
	}
	let { review, path, locale, fields, stored, names, onreview }: Props = $props();

	const labels = {
		pending: 'Awaiting review',
		approved: 'Approved',
		changes: 'Changes requested',
	};
	const outdated = $derived(review.version !== stored.seen.draft);
	const changed = $derived(
		Object.keys(changesOf(stored.live ?? {}, review.data)).map((handle) => ({
			handle,
			label: fields.find((field) => field.handle === handle)?.label ?? handle,
		})),
	);

	let comparing = $state(false);
	let feedback = $state('');
	let failure = $state('');
	let busy = $state(false);
	let heading: HTMLElement;

	async function act(action: 'decide-review' | 'withdraw-review', body: object, done: string) {
		if (busy) return;
		busy = true;
		failure = '';
		const result = await api('POST', `${path}/${action}`, {
			locale,
			id: review.id,
			...body,
		});
		busy = false;
		if (result.ok) {
			toast.success(done);
			// The pressed button disappears.
			heading.focus();
			onreview(result.data.review);
			return;
		}
		failure = result.errors[0]?.message ?? result.message;
		if (result.status === 409) {
			onreview((result.details as { review?: ReviewView }).review);
		}
	}
	const decide = (decision: 'approved' | 'changes') =>
		act(
			'decide-review',
			{ decision, feedback },
			decision === 'approved' ? 'Version approved' : 'Changes requested',
		);
</script>

<section class="bg-card p-4 text-card-foreground" aria-labelledby="review">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="review" class="text-lg font-semibold" tabindex="-1" bind:this={heading}>Review</h2>
		<Badge>{labels[review.status]}</Badge>
	</div>
	<div class="mt-4 flex flex-col items-start gap-4">
		<dl class="grid w-full grid-cols-[6rem_minmax(0,1fr)] gap-y-2 wrap-anywhere">
			<dt class="text-muted-foreground">Reviewer</dt>
			<dd>{review.reviewer}</dd>
			<dt class="text-muted-foreground">Requested</dt>
			<dd>
				{review.requester ? `${review.requester}, ` : ''}{formatAgo(review.requested).toLowerCase()}
			</dd>
			{#if review.note}
				<dt class="text-muted-foreground">Note</dt>
				<dd class="whitespace-pre-wrap">{review.note}</dd>
			{/if}
			{#if review.feedback}
				<dt class="text-muted-foreground">Feedback</dt>
				<dd class="whitespace-pre-wrap">{review.feedback}</dd>
			{/if}
		</dl>
		{#if outdated}
			<Alert variant="warning">
				The draft changed later. The review covers the earlier version.
			</Alert>
		{/if}
		{#if review.status === 'pending' && !review.reviewerCanDecide}
			<Alert variant="warning">
				{review.reviewer} can no longer publish this entry. Request a review from someone else.
			</Alert>
		{/if}
		{#if failure}<Alert>{failure}</Alert>{/if}
		<Button variant="outline" onclick={() => (comparing = true)}>View changes</Button>
		{#if review.may.decide}
			<Field id="review-feedback" label="Feedback" class="w-full">
				{#snippet children(control)}
					<Textarea {...control} bind:value={feedback} maxlength={1000} />
				{/snippet}
			</Field>
			<div class="flex flex-wrap gap-2">
				<Button onclick={() => decide('approved')} disabled={busy}>Approve</Button>
				<Button variant="outline" onclick={() => decide('changes')} disabled={busy}>
					Request changes
				</Button>
			</div>
			<p class="text-muted-foreground">Approval covers this version only.</p>
		{/if}
		{#if review.may.withdraw}
			<Button
				variant="outline"
				disabled={busy}
				onclick={() => act('withdraw-review', {}, 'Request withdrawn')}
			>
				Withdraw request
			</Button>
		{/if}
	</div>
</section>

<Dialog
	bind:open={comparing}
	title="Changes in the reviewed version"
	description="Compared with what is on the site now."
	class="max-w-140"
>
	<div class="flex flex-col gap-6">
		{#each changed as { handle, label } (handle)}
			<section aria-label={label}>
				<h3 class="text-base font-semibold">{label}</h3>
				<dl class="mt-3 flex flex-col gap-3">
					{#each [['Published', stored.live], ['Reviewed version', review.data]] as const as [name, values] (name)}
						<div>
							<dt class="text-muted-foreground">{name}</dt>
							<dd
								class="mt-1 max-h-40 overflow-y-auto font-medium wrap-anywhere whitespace-pre-wrap"
							>
								{showValue(values?.[handle], names)}
							</dd>
						</div>
					{/each}
				</dl>
			</section>
		{:else}
			<p>This version is the same as the published one.</p>
		{/each}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (comparing = false)}>Close</Button>
	{/snippet}
</Dialog>
