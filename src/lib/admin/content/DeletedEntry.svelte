<script lang="ts">
	import { PAGES, thingOf } from '../../admin-path.ts';
	import type { DeletedRow } from '../../server/content/deleted-types.ts';
	import { formatDate } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import RestoreEntry from './RestoreEntry.svelte';

	/** Behind a direct link to an entry that is in Deleted. */
	interface Props {
		collection: string;
		row: DeletedRow;
		onrestored: () => void;
	}
	let { collection, row, onrestored }: Props = $props();
	let dialog: RestoreEntry;
</script>

<PageHeader
	title={collection === PAGES ? 'Page not found' : 'Entry not found'}
	context={collection === PAGES ? 'Pages' : 'Collections'}
>
	<Button variant="outline" href="/admin">Back to dashboard</Button>
</PageHeader>
<Card as="section" padding={6} class="flex flex-col items-start gap-4">
	<h2 class="font-display text-2xl font-semibold wrap-anywhere">“{row.title}” was deleted</h2>
	<p class="text-muted-foreground">
		{row.by} deleted it on {formatDate(row.deleted)}.
		{row.mayRestore ? 'You can restore it' : 'Someone who can delete it can also restore it'} until {formatDate(
			row.expires,
		)}. It returns as a draft with its original address.
	</p>
	{#if row.mayRestore}
		<Button onclick={() => dialog.restore(row)}>Restore {thingOf(collection)}</Button>
	{/if}
</Card>
<RestoreEntry bind:this={dialog} {collection} {onrestored} />
