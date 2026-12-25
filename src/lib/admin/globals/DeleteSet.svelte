<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { Impact } from '../../server/globals/global-impact-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count } from '../format.ts';
	import { restoreThing } from '../restore-things.ts';
	import { setKinds, type SetArea } from './set-kinds.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import PagesByLocale from '../ui/PagesByLocale.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	interface Target {
		handle: string;
		title: string;
	}
	let { area, ondeleted }: { area: SetArea; ondeleted: () => void } = $props();
	const kind = $derived(setKinds[area]);

	let open = $state(false);
	let target = $state.raw<Target>();
	let result = $state.raw<ApiResult<Impact>>();
	let message = $state('');
	let busy = $state(false);
	const impact = $derived(result?.ok ? result.data : undefined);

	export function ask(next: Target) {
		target = next;
		message = '';
		result = undefined;
		open = true;
		void load();
	}
	async function load() {
		result = await api('GET', `${area}/${target!.handle}/impact`);
	}

	async function remove() {
		if (busy || !target || !impact) return;
		busy = true;
		message = '';
		const { handle, title } = target;
		const answer = await api('DELETE', `${area}/${handle}`, { seen: impact.seen });
		if (!answer.ok) {
			message = answer.message;
			if (answer.status === 409) await load();
			busy = false;
			return;
		}
		busy = false;
		open = false;
		toast.success(`${title} deleted`, {
			description: `Restore it within 30 days from Deleted ${kind.things}.`,
			duration: 10_000,
			action: {
				label: 'Undo',
				onClick: () => void restoreThing(area, { name: handle, title }),
			},
		});
		changes[area]++;
		ondeleted();
	}
</script>

{#if target}
	<Dialog
		bind:open={() => open, (next) => !busy && (open = next)}
		title="Delete {target.title}?"
		description="You can restore it from Deleted for 30 days. Its drafts are kept with it."
	>
		{#if result && !result.ok}
			<TableState title="Unable to load the pages" message={result.message} onretry={load} />
		{:else if !impact}
			<Skeleton class="h-24 w-full" />
		{:else}
			<div class="flex flex-col gap-4">
				{#if message}<Alert>{message}</Alert>{/if}
				{#if impact.locales.length === 0}
					<p class="text-muted-foreground">{kind.nothingLive}</p>
				{:else}
					<Alert variant="warning" title={kind.gone}>
						Where it uses them, {count(impact.pages.length, 'live page')}
						{kind.fallback}.
						{#if impact.hidden}So do pages that you cannot open.{/if}
					</Alert>
					{#if impact.pages.length > 0}<PagesByLocale pages={impact.pages} />{/if}
				{/if}
			</div>
		{/if}
		{#snippet footer()}
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button variant="destructive" onclick={remove} disabled={!impact || busy}>
				Delete {kind.short}
			</Button>
		{/snippet}
	</Dialog>
{/if}
