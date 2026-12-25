<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { adminPath } from '../../admin-path.ts';
	import type { Uses } from '../../server/assets/uses.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { placesOf, usedOn } from './form-uses.ts';
	import { restoreThing } from '../restore-things.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Table from '../ui/Table.svelte';
	import TableState from '../ui/TableState.svelte';

	/** Where a form is, for a look or before its deletion. */
	interface Target {
		handle: string;
		title: string;
	}
	let { ondeleted }: { ondeleted: () => void } = $props();

	let open = $state(false);
	let deleting = $state(false);
	let target = $state.raw<Target>();
	let result = $state.raw<ApiResult<Uses>>();
	let message = $state('');
	let busy = $state(false);
	const uses = $derived(result?.ok ? result.data : undefined);
	const places = $derived(placesOf(uses?.uses ?? []));
	const isHidden = $derived(uses?.restricted === 'hidden');

	function start(next: Target, isDeletion: boolean) {
		target = next;
		deleting = isDeletion;
		message = '';
		result = undefined;
		open = true;
		void load();
	}
	export const show = (next: Target) => start(next, false);
	export const ask = (next: Target) => start(next, true);

	async function load() {
		result = await api('GET', `forms/${target!.handle}/usage`);
	}
	async function remove() {
		if (busy || !target || !uses) return;
		busy = true;
		message = '';
		const { handle, title } = target;
		const answer = await api('DELETE', `forms/${handle}`, { seen: uses.seen });
		if (!answer.ok) {
			message = answer.message;
			if (answer.status === 409) await load();
			busy = false;
			return;
		}
		busy = false;
		open = false;
		toast.success(`${title} deleted`, {
			description: 'Restore it within 30 days from Deleted forms.',
			duration: 10_000,
			action: {
				label: 'Undo',
				onClick: () => void restoreThing('forms', { name: handle, title }),
			},
		});
		changes.forms++;
		ondeleted();
	}
	const title = $derived.by(() => {
		if (deleting) return `Delete ${target?.title}?`;
		if (!uses) return 'Usage';
		if (places.length > 0) return `${target?.title} is ${usedOn(uses.uses).toLowerCase()}`;
		return isHidden ? `Usage of ${target?.title}` : `${target?.title} is not used`;
	});
	const description = $derived.by(() => {
		if (deleting)
			return 'You can restore it from Deleted for 30 days, with everything it collected.';
		return places.length > 0
			? 'Changes to its fields appear on all of them after you save.'
			: undefined;
	});
</script>

{#if target}
	<Dialog
		bind:open={() => open, (next) => !busy && (open = next)}
		{title}
		{...description === undefined ? {} : { description }}
		class="max-w-140"
	>
		{#if result && !result.ok}
			<TableState title="Unable to load the usage" message={result.message} onretry={load} />
		{:else if !uses}
			<Skeleton class="h-24 w-full" />
		{:else}
			<div class="flex flex-col gap-4">
				{#if message}<Alert>{message}</Alert>{/if}
				{#if deleting && places.length > 0}
					<Alert variant="warning">
						{usedOn(uses.uses)}. The form disappears from there at once.
					</Alert>
				{/if}
				{#if places.length > 0}
					<Table label="Places of the form" plain>
						{#snippet head()}
							<th>Used in</th>
							<th>Site</th>
							<th>Status</th>
							<th><span class="sr-only">Open</span></th>
						{/snippet}
						{#each places as place (`${place.collection}/${place.key}/${place.field}`)}
							<tr>
								<td class="w-full max-w-0 min-w-28 py-2">
									<p class="truncate font-medium">{place.title}</p>
									<p class="truncate text-muted-foreground">{place.label}</p>
								</td>
								<td class="text-muted-foreground">
									{place.locales.map((locale) => locale.toUpperCase()).join(', ')}
								</td>
								<td class="text-muted-foreground">{place.isLive ? 'Published' : 'Draft'}</td>
								<td>
									<Button
										variant="ghost"
										size="sm"
										href="/admin/{adminPath(place.collection, place.key)}?{new URLSearchParams({
											locale: place.locales[0]!,
											field: place.field,
										})}"
										aria-label="Open {place.title}"
									>
										Open
									</Button>
								</td>
							</tr>
						{/each}
					</Table>
				{/if}
				{#if isHidden}
					<Alert variant="info">The form is also in places that your role does not show.</Alert>
				{:else if places.length === 0}
					<p class="text-muted-foreground">No page has this form.</p>
				{/if}
			</div>
		{/if}
		{#snippet footer()}
			<Button variant="outline" onclick={() => (open = false)}>
				{deleting ? 'Cancel' : 'Close'}
			</Button>
			{#if deleting}
				<Button variant="destructive" onclick={remove} disabled={!uses || busy}>Delete form</Button>
			{/if}
		{/snippet}
	</Dialog>
{/if}
