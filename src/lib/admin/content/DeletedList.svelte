<script lang="ts" generics="Row extends { by: string; deleted: string; expires: string }">
	import type { Snippet } from 'svelte';
	import { count, daysUntil, formatDate } from '../format.ts';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Caption from '../ui/Caption.svelte';
	import Empty from '../ui/Empty.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import ResourceList from '../ui/ResourceList.svelte';

	/** What deleted files, entries and the rest have in common: 30 days to bring them back. */
	interface Props {
		/** What the list is of, one and many: `menu`, `menus`. */
		thing: string;
		things: string;
		context: string;
		back: string;
		result: { ok: true } | { ok: false; message: string } | undefined;
		onretry: () => void;
		/** The rows after the search and the filters. */
		rows: Row[];
		/** All that are deleted. Unknown until they load. */
		total: number | undefined;
		keyOf: (row: Row) => string;
		/** As the questions and the buttons call it. */
		nameOf: (row: Row) => string;
		/** Whether the row gets a menu. */
		mayAct: (row: Row) => boolean;
		search: string;
		onsearch: (value: string) => void;
		toolbar?: Snippet;
		/** The search and the filters. */
		narrowed: { active: boolean; clear: () => void; by?: 'search' | 'filters' };
		/** Headers before "Deleted by". */
		head: Snippet;
		/** Cells under those headers. */
		cells: Snippet<[Row]>;
		/** How many of them. */
		leading: number;
		/** Width of a loading cell but the first. */
		width: string;
		onrestore: (row: Row) => void;
		/** After a question, which `eraseTitle` and `eraseDescription` ask. */
		onerase: (row: Row) => void;
		eraseTitle: (row: Row | undefined) => string;
		eraseDescription: string;
	}

	let {
		thing,
		things,
		context,
		back,
		result,
		onretry,
		rows,
		total,
		keyOf,
		nameOf,
		mayAct,
		search,
		onsearch,
		toolbar,
		narrowed,
		head: leadingHead,
		cells,
		leading,
		width,
		onrestore,
		onerase,
		eraseTitle,
		eraseDescription,
	}: Props = $props();

	/** What the question is about. */
	let doomed = $state.raw<Row>();
	let erasing = $state(false);
</script>

<PageHeader title="Deleted {things}" {context} {back} />
<ResourceList
	label="Deleted {things}"
	{things}
	{result}
	{onretry}
	shown={rows.length}
	{search}
	placeholder="Search {things}…"
	{onsearch}
	{toolbar}
	{narrowed}
	columns={leading + 4}
	widths={['w-60', width]}
	footer={total === undefined ? undefined : footer}
>
	{#snippet head()}
		{@render leadingHead()}
		<th>Deleted by</th>
		<th>Deleted</th>
		<th>Days left</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each rows as row (keyOf(row))}
		<tr class="hover:bg-secondary">
			{@render cells(row)}
			<td>{row.by}</td>
			<Caption as="td">{formatDate(row.deleted)}</Caption>
			<td class="font-mono text-xs text-muted-foreground">{daysUntil(row.expires)}</td>
			<td class="w-12">
				{#if mayAct(row)}
					<ActionsMenu label="Actions for {nameOf(row)}">
						<MenuItem onSelect={() => onrestore(row)}>Restore</MenuItem>
						<MenuSeparator />
						<MenuItem
							danger
							onSelect={() => {
								doomed = row;
								erasing = true;
							}}
						>
							Delete permanently
						</MenuItem>
					</ActionsMenu>
				{/if}
			</td>
		</tr>
	{/each}
	{#snippet empty()}
		<Empty title="Nothing deleted" text="Deleted {things} stay here for 30 days." />
	{/snippet}
</ResourceList>
<AlertDialog
	bind:open={erasing}
	destructive
	title={eraseTitle(doomed)}
	description={eraseDescription}
	confirm="Delete permanently"
	onconfirm={() => doomed && onerase(doomed)}
/>

{#snippet footer()}
	<Caption>
		<span role="status">
			{rows.length === total ? '' : `${rows.length} of `}{count(
				total ?? 0,
				`deleted ${thing}`,
				`deleted ${things}`,
			)}
		</span>
		<span class="mx-6" aria-hidden="true">·</span> Removed permanently after 30 days
	</Caption>
{/snippet}
