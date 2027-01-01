<script lang="ts">
	import type { ImportView, UndoGroup, UndoResult } from '../../server/import/import-types.ts';
	import { count, formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Caption from '../ui/Caption.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import Table from '../ui/Table.svelte';
	import { entryLink } from './import-names.ts';

	/** How the undo ended, and what stays on the site. */
	let { view, undo }: { view: ImportView; undo: UndoResult } = $props();

	const list = (parts: string[]) => new Intl.ListFormat('en').format(parts);
	const entries = (amount: number) => count(amount, 'entry', 'entries');
	const isWhole = $derived(view.state === 'undone');
	const moved = $derived(undo.moved);
	const others = $derived(
		[
			moved.files > 0 && count(moved.files, 'file'),
			moved.terms > 0 && count(moved.terms, 'term'),
			moved.menus > 0 && count(moved.menus, 'menu'),
		].filter((part) => part !== false),
	);
	const staying = $derived(
		undo.stay.entries.reduce((sum, { published, edited }) => sum + published + edited, 0),
	);
	const names: Record<UndoGroup['kind'], (amount: number, title: string) => string> = {
		entries: entries,
		files: (amount) => count(amount, 'file'),
		terms: (amount, title) => `${count(amount, 'term')} in ${title}`,
		menus: (amount) => count(amount, 'menu'),
		collection: (_, title) => `${title} collection`,
		taxonomy: (_, title) => `${title} taxonomy`,
	};
	const rest = $derived([
		...undo.stay.groups.map(({ kind, title = '', amount }) => names[kind](amount, title)),
		...(undo.stay.redirects > 0 ? [count(undo.stay.redirects, 'redirect')] : []),
	]);
	const isMade = ({ kind }: { kind: UndoGroup['kind'] }) =>
		kind === 'collection' || kind === 'taxonomy';
	const reasons = $derived([
		...(undo.stay.redirects > 0 || undo.stay.groups.some((group) => !isMade(group))
			? ['The site still uses this, or somebody has changed it.']
			: []),
		...(undo.stay.groups.some(isMade) ? ['An undo never deletes a collection or a taxonomy.'] : []),
	]);
</script>

<div class="mb-8 flex flex-col gap-8">
	<div class="flex flex-col gap-4">
		<Alert
			variant={isWhole ? 'success' : 'warning'}
			title={isWhole ? 'Import undone' : 'The undo is not finished'}
		>
			<p>
				{#if !isWhole}
					{undo.reason ?? `${entries(undo.failed.length)} could not be deleted.`} Undo the import once
					more to finish.
				{/if}
				{#if moved.entries > 0}
					{entries(moved.entries)}
					{moved.entries === 1 ? 'was' : 'were'} moved to Deleted and can be restored until
					{formatDate(undo.until)}.
				{/if}
				{#if others.length > 0}{list(others)} went there too.{/if}
				{#if moved.redirects > 0}
					{count(moved.redirects, 'redirect')}
					{moved.redirects === 1 ? 'was' : 'were'} removed.
				{/if}
				The live site hasn’t changed.
			</p>
		</Alert>
		{#if undo.failed.length > 0}
			<Table label="Not deleted">
				{#snippet head()}
					<th>Not deleted</th>
					<th>Reason</th>
				{/snippet}
				{#each undo.failed as { entry, title, message } (entry)}
					<tr class="relative hover:bg-secondary">
						<td class="w-1/2 break-words !whitespace-normal">
							<RowLink href={entryLink(entry, view)}>{title}</RowLink>
						</td>
						<td class="break-words !whitespace-normal text-muted-foreground">{message}</td>
					</tr>
				{/each}
				{#snippet footer()}<Caption>{entries(undo.failed.length)}</Caption>{/snippet}
			</Table>
		{/if}
	</div>

	{#if isWhole && staying > 0}
		<section aria-labelledby="import-stays">
			<h2 id="import-stays" class="font-medium">Entries that stay</h2>
			<p class="mt-1 mb-3 text-muted-foreground">They were published or edited after the import.</p>
			<Table label="Entries that stay">
				{#snippet head()}
					<th>Collection</th>
					<th>Published</th>
					<th>Edited</th>
				{/snippet}
				{#each undo.stay.entries as { handle, title, published, edited } (handle)}
					<tr class="relative hover:bg-secondary">
						<td class="w-1/2">
							<RowLink href={handle === 'pages' ? '/admin/pages' : `/admin/collections/${handle}`}>
								{title}
							</RowLink>
						</td>
						<td>{published}</td>
						<td>{edited}</td>
					</tr>
				{/each}
				{#snippet footer()}<Caption>{entries(staying)}</Caption>{/snippet}
			</Table>
		</section>
	{/if}
	{#if isWhole && rest.length > 0}
		<section aria-labelledby="import-stays-too">
			<h2 id="import-stays-too" class="font-medium">What else stays</h2>
			<p class="mt-1 text-muted-foreground">
				{list(rest)}. {reasons.join(' ')}
			</p>
		</section>
	{/if}
</div>
