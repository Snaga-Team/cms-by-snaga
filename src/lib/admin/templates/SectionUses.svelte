<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { SectionUsage } from '../../server/templates/section-impact.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { restoreThing } from '../restore-things.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import SectionPages from './SectionPages.svelte';

	/** Where a shared section or one variant of it is. What is used nowhere can be deleted. */
	interface Target {
		/** Of the section. */
		handle: string;
		title: string;
		variant?: { handle: string; title: string };
	}
	interface Props {
		mayDelete: boolean;
		ondeleted?: () => void;
	}
	let { mayDelete, ondeleted }: Props = $props();

	let open = $state(false);
	let target = $state.raw<Target>();
	let result = $state.raw<ApiResult<SectionUsage>>();
	let message = $state('');
	let busy = $state(false);
	const usage = $derived(result?.ok ? result.data : undefined);
	const isUsed = $derived(
		usage !== undefined && usage.pages.length + usage.templates.length + usage.hidden > 0,
	);
	const thing = $derived(target?.variant ? 'variant' : 'section');
	/** Without the first variant there is no section. */
	const isRemovable = $derived(mayDelete && target?.variant?.handle !== 'default');
	const path = $derived(
		target &&
			(`sections/${target.handle}${target.variant ? `/variants/${target.variant.handle}` : ''}` as const),
	);

	export function ask(next: Target) {
		target = next;
		message = '';
		result = undefined;
		open = true;
		void load();
	}
	async function load() {
		result = await api('GET', `${path!}/usage`);
	}
	async function remove() {
		if (busy || !target || !usage || isUsed) return;
		busy = true;
		message = '';
		const { handle, title, variant } = target;
		const answer = await api('DELETE', path!, { seen: usage.seen });
		if (!answer.ok) {
			message = answer.errors[0]?.message ?? answer.message;
			// Someone may have used it meanwhile.
			await load();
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
						description: 'Restore it within 30 days from Deleted shared sections.',
						duration: 10_000,
						action: {
							label: 'Undo',
							onClick: () => void restoreThing('sections', { name: handle, title }),
						},
					},
		);
		changes.sections++;
		ondeleted?.();
	}
</script>

{#if target}
	<Dialog
		bind:open={() => open, (next) => !busy && (open = next)}
		title={target.variant ? `${target.title} / ${target.variant.title}` : target.title}
		class="max-w-140"
	>
		{#if result && !result.ok}
			<TableState title="Unable to load the uses" message={result.message} onretry={load} />
		{:else if !usage}
			<Skeleton class="h-24 w-full" />
		{:else}
			<div class="flex flex-col gap-4">
				{#if message}<Alert>{message}</Alert>{/if}
				{#if isUsed}
					<SectionPages pages={usage.pages} templates={usage.templates} hidden={usage.hidden} />
					{#if isRemovable}
						<p class="text-muted-foreground">
							To delete this {thing}, remove it from all of these places first.
						</p>
					{/if}
				{:else}
					<div>
						<p class="text-base font-semibold">Not used anywhere</p>
						{#if isRemovable}
							<p class="mt-1 text-muted-foreground">
								You can delete it without changing the site.
								{#if !target.variant}Restore it from Deleted for 30 days.{/if}
							</p>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
		{#snippet footer()}
			<Button variant="outline" onclick={() => (open = false)}>Close</Button>
			{#if isRemovable && usage && !isUsed}
				<Button variant="destructive" onclick={remove} disabled={busy}>Delete {thing}</Button>
			{/if}
		{/snippet}
	</Dialog>
{/if}
