<script lang="ts">
	import { untrack } from 'svelte';
	import type { ImportView, UndoGroup, UndoReview } from '../../server/import/import-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Table from '../ui/Table.svelte';

	/** Shows what goes and what stays, and starts the undo. */
	interface Props {
		open: boolean;
		view: ImportView;
		onconfirm: (body: { edited: boolean; seen: string }) => Promise<unknown>;
	}
	let { open = $bindable(), view, onconfirm }: Props = $props();

	let review = $state.raw<ApiResult<UndoReview>>();
	let edited = $state(false);
	let busy = $state(false);

	const found = $derived(review?.ok ? review.data : undefined);
	const plan = $derived(edited ? found?.all : found?.untouched);
	const isEmpty = $derived(
		plan !== undefined && plan.redirects.go === 0 && plan.groups.every(({ go }) => go === 0),
	);
	const names: Record<UndoGroup['kind'], (title: string) => string> = {
		entries: () => 'Entries',
		files: () => 'Files',
		terms: (title) => title,
		menus: () => 'Menus',
		collection: (title) => `${title} collection`,
		taxonomy: (title) => `${title} taxonomy`,
	};

	async function load() {
		review = undefined;
		edited = false;
		review = await api('GET', `import/${view.id}/undo`);
	}
	$effect(() => {
		// Only the opening counts: the page around refreshes its view while the dialog is open.
		if (open) void untrack(load);
	});

	async function confirm() {
		if (busy || !plan) return;
		busy = true;
		await onconfirm({ edited, seen: plan.seen });
		busy = false;
		// Also after a refusal: the numbers are old then.
		open = false;
	}
</script>

<Dialog
	bind:open
	class="max-w-140"
	title="Undo import from {view.file}?"
	description="Published and edited entries stay, with everything they use. The rest can be restored from Deleted for 30 days."
>
	{#if review?.ok === false}
		<Alert title="Unable to look at the import">
			<p>{review.message}</p>
			<Button variant="outline" size="sm" class="mt-2" onclick={load}>Try again</Button>
		</Alert>
	{:else if !plan || !found}
		<p class="sr-only" role="status">Counting what goes and what stays</p>
		<Skeleton class="h-60 w-full" />
	{:else}
		<div class="flex flex-col gap-4">
			<div aria-live="polite">
				<Table label="What goes and what stays" plain dense>
					{#snippet head()}
						<th>Items</th>
						<th>Moved to Deleted</th>
						<th>Stay</th>
					{/snippet}
					{#each plan.groups as { kind, title = '', go, stay } (`${kind}/${title}`)}
						<tr>
							<td class="w-1/2 py-1.5 break-words !whitespace-normal">{names[kind](title)}</td>
							<td>{go}</td>
							<td>{stay}</td>
						</tr>
					{/each}
					{#snippet footer()}
						<Caption>
							{#if plan.redirects.go + plan.redirects.stay === 0}
								No redirects
							{:else}
								{count(plan.redirects.go, 'redirect')}
								{plan.redirects.go === 1 ? 'is' : 'are'} removed, {plan.redirects.stay}
								{plan.redirects.stay === 1 ? 'stays' : 'stay'}
							{/if}
						</Caption>
					{/snippet}
				</Table>
			</div>
			{#if found.edited > 0}
				<CheckboxRow bind:checked={edited}>
					Also delete the {count(found.edited, 'edited entry', 'edited entries')}
				</CheckboxRow>
			{/if}
			{#if isEmpty}
				<p class="text-muted-foreground">
					All that the import made stays, so nothing can be undone.
				</p>
			{/if}
		</div>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			variant="destructive"
			disabled={busy || !plan || (isEmpty && !view.undo)}
			onclick={confirm}
		>
			Undo import
		</Button>
	{/snippet}
</Dialog>
