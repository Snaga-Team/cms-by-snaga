<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import LinkIcon from '@lucide/svelte/icons/link';
	import type { FieldsetUsage } from '../../server/blueprints/blueprint-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { builderPath } from './blueprint-place.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	/** Every place of a fieldset. The parent makes a new dialog for every opening. */
	let { open = $bindable(), handle }: { open: boolean; handle: string } = $props();
	let result = $state.raw<ApiResult<FieldsetUsage>>();
	async function load() {
		result = undefined;
		result = await api('GET', `blueprints/fieldsets/${handle}/usage`);
	}
	void load();
</script>

<Dialog
	bind:open
	title={result?.ok ? `Usage of ${result.data.title}` : 'Usage'}
	description={result?.ok && result.data.uses.some(({ isDirect }) => !isDirect)
		? 'Nested: the link is inside another fieldset.'
		: undefined}
>
	{#if !result}
		<Skeleton class="h-24 w-full" />
	{:else if !result.ok}
		<TableState title="Unable to load the uses" message={result.message} onretry={load} />
	{:else if result.data.uses.length === 0}
		<p class="text-muted-foreground">No blueprint uses it.</p>
	{:else}
		<ul class="flex flex-col gap-2">
			{#each result.data.uses as { area, owner, path, field, isDirect } (`${area}/${owner}/${field}`)}
				<li>
					<a
						href={builderPath(area, owner, field)}
						onclick={() => (open = false)}
						class="flex min-h-10 items-center gap-2 border px-3 py-1.5 hover:bg-muted"
					>
						<LinkIcon class="size-4 shrink-0" aria-hidden="true" />
						<span class="min-w-0 flex-1 wrap-anywhere">{path}</span>
						<span class="text-xs text-muted-foreground">{isDirect ? 'Direct' : 'Nested'}</span>
						<ChevronRight class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					</a>
				</li>
			{/each}
		</ul>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
	{/snippet}
</Dialog>
