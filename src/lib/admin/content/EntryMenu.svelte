<script lang="ts">
	import { goto } from '$app/navigation';
	import { adminPath, PAGES, thingOf } from '../../admin-path.ts';
	import type { EntryRow } from '../../server/content/content-types.ts';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';

	interface Props {
		collection: string;
		row: EntryRow;
		publishIn: string[];
		/** Undefined without the right to create. */
		onaddchild?: (() => void) | undefined;
		onunpublish: () => void;
		ondelete: () => void;
	}
	let { collection, row, publishIn, onaddchild, onunpublish, ondelete }: Props = $props();

	const isLive = $derived(
		row.locales.some(
			({ locale, status }) => status && status !== 'draft' && publishIn.includes(locale),
		),
	);
</script>

<ActionsMenu label="Actions for {row.title}">
	<MenuItem
		onSelect={() => void goto(`/admin/${adminPath(collection, row.key)}?locale=${row.locale}`)}
	>
		{collection === PAGES ? 'Edit' : 'Open'}
	</MenuItem>
	{#if onaddchild}
		<MenuItem onSelect={onaddchild}>Add child page</MenuItem>
	{/if}
	{#if row.liveAddress}
		<MenuItem>
			{#snippet child({ props })}
				<a {...props} href={row.liveAddress} target="_blank">View on site</a>
			{/snippet}
		</MenuItem>
	{/if}
	{#if isLive}
		<MenuItem onSelect={onunpublish}>Unpublish</MenuItem>
	{/if}
	{#if row.mayDelete}
		<MenuSeparator />
		<MenuItem danger onSelect={ondelete}>
			Delete {thingOf(collection)}
		</MenuItem>
	{/if}
</ActionsMenu>
