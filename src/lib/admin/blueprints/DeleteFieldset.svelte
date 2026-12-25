<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { FieldsetUsage } from '../../server/blueprints/blueprint-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { builderPath } from './blueprint-place.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	/** Not in Deleted: the earlier file can come back from Git. */
	interface Props {
		open: boolean;
		handle: string;
		title: string;
		ondeleted: () => void;
	}
	let { open = $bindable(), handle, title, ondeleted }: Props = $props();

	let result = $state.raw<ApiResult<FieldsetUsage>>();
	let message = $state('');
	let busy = $state(false);
	const path = $derived(`blueprints/fieldsets/${handle}` as const);
	const usage = $derived(result?.ok ? result.data : undefined);
	/** Those with the link in them. The others follow. */
	const direct = $derived(usage?.uses.filter(({ isDirect }) => isDirect) ?? []);
	const owners = $derived(new Set(direct.map(({ area, owner }) => `${area}/${owner}`)).size);

	async function load() {
		result = await api('GET', `${path}/usage`);
	}
	void load();
	async function remove() {
		if (busy || !usage) return;
		busy = true;
		message = '';
		const answer = await api('DELETE', path, {
			seen: usage.seen ?? '',
			detachAll: direct.length > 0,
		});
		if (!answer.ok) {
			message = answer.errors.map((error) => error.message).join(' ') || answer.message;
			if (answer.status === 409) await load();
			busy = false;
			return;
		}
		busy = false;
		toast.success(`${title} deleted`, {
			description: direct.length > 0 ? 'Its fields stay where they were used.' : undefined,
		});
		ondeleted();
		// The parent forgets the fieldset here, and with it the title.
		open = false;
	}
</script>

<Dialog
	bind:open={() => open, (next) => !busy && (open = next)}
	title="Delete {title}?"
	description="It does not go to Deleted. An earlier file can be restored from Git if it was committed."
>
	{#if result && !result.ok}
		<TableState title="Unable to load the uses" message={result.message} onretry={load} />
	{:else if !usage}
		<Skeleton class="h-24 w-full" />
	{:else}
		<div class="flex flex-col gap-4">
			{#if message}<Alert>{message}</Alert>{/if}
			{#if direct.length === 0}
				<p class="text-muted-foreground">No blueprint uses it.</p>
			{:else}
				<Alert
					variant="warning"
					title="{count(owners, 'definition')} still {owners === 1
						? 'references'
						: 'reference'} {title}."
				>
					Every instance becomes a local group with the same stored paths.
				</Alert>
				<ul class="flex max-h-56 flex-col gap-1 overflow-y-auto">
					{#each usage.uses as { area, owner, path, field, isDirect } (`${area}/${owner}/${field}`)}
						<li class="flex items-center justify-between gap-3">
							<a href={builderPath(area, owner, field)} class="underline">{path}</a>
							<span class="text-xs text-muted-foreground">{isDirect ? 'Direct' : 'Nested'}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
	{#snippet footer()}
		<Button variant="outline" disabled={busy} onclick={() => (open = false)}>Cancel</Button>
		<Button variant="destructive" onclick={remove} disabled={!usage || busy}>
			{direct.length > 0 ? 'Detach all and delete' : 'Delete fieldset'}
		</Button>
	{/snippet}
</Dialog>
