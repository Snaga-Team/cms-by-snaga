<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { TemplateUsage } from '../../server/templates/template-impact.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import { restoreThing } from '../restore-things.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import PagesByLocale from '../ui/PagesByLocale.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	/** Deletes a template or one layout of it. What uses it gets a replacement first. */
	interface Target {
		/** Of the template. */
		handle: string;
		title: string;
		variant?: { handle: string; title: string };
	}
	let { ondeleted }: { ondeleted: () => void } = $props();

	let open = $state(false);
	let target = $state.raw<Target>();
	let result = $state.raw<ApiResult<TemplateUsage>>();
	let to = $state('');
	let message = $state('');
	let busy = $state(false);
	const usage = $derived(result?.ok ? result.data : undefined);
	const entries = $derived(usage ? usage.entries.length + usage.hidden : 0);
	const isUsed = $derived(usage !== undefined && (entries > 0 || usage.collections.length > 0));
	const thing = $derived(target?.variant ? 'variant' : 'template');
	const name = $derived(target?.variant?.title ?? target?.title);
	const isBlocked = $derived(isUsed && usage?.choices.length === 0);
	const path = $derived(
		target &&
			(`templates/${target.handle}${target.variant ? `/variants/${target.variant.handle}` : ''}` as const),
	);

	export function ask(next: Target) {
		target = next;
		message = '';
		to = '';
		result = undefined;
		open = true;
		void load();
	}
	async function load() {
		result = await api('GET', `${path!}/usage`);
	}
	async function remove() {
		if (busy || !target || !usage || isBlocked) return;
		if (isUsed && !to) {
			message = 'Choose a replacement first.';
			document.getElementById('replacement')?.focus();
			return;
		}
		busy = true;
		message = '';
		const { handle, title, variant } = target;
		const answer = await api('DELETE', path!, { seen: usage.seen, ...(to && { to }) });
		if (!answer.ok) {
			message = answer.errors[0]?.message ?? answer.message;
			if (answer.status === 409) await load();
			busy = false;
			return;
		}
		busy = false;
		open = false;
		toast.success(
			`${variant?.title ?? title} deleted`,
			variant
				? {}
				: {
						description: 'Restore it within 30 days from Deleted templates.',
						duration: 10_000,
						action: {
							label: 'Undo',
							onClick: () => void restoreThing('templates', { name: handle, title }),
						},
					},
		);
		changes.templates++;
		ondeleted();
	}
</script>

{#if target}
	<Dialog
		bind:open={() => open, (next) => !busy && (open = next)}
		title="Delete {name}?"
		description={target.variant
			? `The layout and its draft are removed from ${target.title}. Entries and their Body stay.`
			: 'You can restore it from Deleted for 30 days. Entries and their Body stay.'}
	>
		{#if result && !result.ok}
			<TableState title="Unable to load the uses" message={result.message} onretry={load} />
		{:else if !usage}
			<Skeleton class="h-24 w-full" />
		{:else}
			<div class="flex flex-col gap-4">
				{#if message}<Alert>{message}</Alert>{/if}
				{#if !isUsed}
					<p class="text-muted-foreground">Nothing uses this {thing}.</p>
				{:else}
					<Alert variant="warning" title="This {thing} is in use">
						{[
							...usage.collections,
							...(entries > 0 ? [count(entries, 'entry', 'entries')] : []),
						].join(', ')}.
						{isBlocked
							? `There is nothing to replace it with. Publish another ${thing} first.`
							: 'Live pages switch to the replacement at once.'}
					</Alert>
					{#if usage.entries.length > 0}
						<PagesByLocale
							pages={usage.entries.map(({ title, locale, key }) => ({
								title,
								locale,
								address: key,
							}))}
						/>
					{/if}
					{#if !isBlocked}
						<Field id="replacement" label="Replace with">
							{#snippet children(control)}
								<Select
									{...control}
									bind:value={to}
									placeholder="Choose a {thing}…"
									options={usage.choices.map(({ handle, title }) => ({
										value: handle,
										label: title,
									}))}
								/>
							{/snippet}
						</Field>
					{/if}
				{/if}
			</div>
		{/if}
		{#snippet footer()}
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button variant="destructive" onclick={remove} disabled={!usage || busy || isBlocked}>
				{isUsed && !isBlocked ? 'Replace and delete' : `Delete ${thing}`}
			</Button>
		{/snippet}
	</Dialog>
{/if}
