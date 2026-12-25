<script lang="ts">
	import type { EntryAddress } from '../../api-routes.ts';
	import { toast } from 'svelte-sonner';
	import type { EntryVersions } from '../../server/content/content-types.ts';
	import type { Reviewer, ReviewView } from '../../server/content/review-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Textarea from '../ui/Textarea.svelte';

	/** The parent makes a new dialog for every opening. */
	interface Props {
		open: boolean;
		path: EntryAddress;
		locale: string;
		title: string;
		stored: EntryVersions;
		onreview: (review: ReviewView | undefined) => void;
	}
	let { open = $bindable(), path, locale, title, stored, onreview }: Props = $props();

	let reviewers = $state.raw<ApiResult<Reviewer[]>>();
	let reviewer = $state('');
	let note = $state('');
	let error = $state('');
	let message = $state('');
	let busy = $state(false);

	async function load() {
		reviewers = undefined;
		const query = new URLSearchParams({ locale });
		reviewers = await api('GET', `${path}/reviewers?${query}`);
		if (reviewers.ok && reviewers.data.length === 1) reviewer = reviewers.data[0]!.id;
	}
	void load();

	async function send(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		message = '';
		error = reviewer ? '' : 'Choose a reviewer';
		if (!error) {
			busy = true;
			const result = await api('POST', `${path}/request-review`, {
				locale,
				seen: stored.seen,
				reviewer,
				note,
			});
			busy = false;
			if (result.ok) {
				open = false;
				onreview(result.data.review);
				toast.success('Review requested');
				return;
			}
			error = result.errors.find(({ handle }) => handle === 'reviewer')?.message ?? '';
			if (!error) message = result.errors[0]?.message ?? result.message;
			const { review } = (result.details ?? {}) as { review?: ReviewView };
			if (review) onreview(review);
		}
		if (error) document.getElementById('review-reviewer')?.focus();
	}
</script>

<Dialog bind:open title="Request review" description="{title} · {locale.toUpperCase()}">
	<form id="review-form" class="flex flex-col gap-6" onsubmit={send} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		{#if !reviewers}
			<p class="sr-only" role="status">Loading reviewers</p>
			<Skeleton class="h-8 w-full" />
		{:else if !reviewers.ok}
			<Alert title="Unable to load reviewers">
				<p>{reviewers.message}</p>
				<Button variant="outline" size="sm" class="mt-2" onclick={load}>Try again</Button>
			</Alert>
		{:else if reviewers.data.length === 0}
			<Alert variant="info">
				Nobody else can publish this entry. Ask an administrator to give someone the right.
			</Alert>
		{:else}
			<Field
				id="review-reviewer"
				label="Reviewer"
				hint="People who can publish this entry."
				error={error || undefined}
			>
				{#snippet children(control)}
					<Select
						{...control}
						options={(reviewers?.ok ? reviewers.data : []).map(({ id, label }) => ({
							value: id,
							label,
						}))}
						placeholder="Choose a reviewer"
						bind:value={reviewer}
						onchange={() => (error = '')}
					/>
				{/snippet}
			</Field>
			<Field id="review-note" label="Note">
				{#snippet children(control)}
					<Textarea {...control} bind:value={note} maxlength={1000} />
				{/snippet}
			</Field>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			type="submit"
			form="review-form"
			disabled={busy || !reviewers?.ok || reviewers.data.length === 0}
		>
			Send request
		</Button>
	{/snippet}
</Dialog>
