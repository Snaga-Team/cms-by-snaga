<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import Caption from './Caption.svelte';
	import Empty from './Empty.svelte';
	import Skeleton from './Skeleton.svelte';
	import Table from './Table.svelte';
	import TableState from './TableState.svelte';
	import TableToolbar from './TableToolbar.svelte';

	interface Props {
		/** Accessible name of the table. */
		label: string;
		/** In the plural, for the messages: `menus`, `global sets`. */
		things: string;
		/** Of the request for the list. Nothing while it loads. */
		result: { ok: true } | { ok: false; message: string } | undefined;
		onretry: () => void;
		/** When the list loads again over its old rows. */
		busy?: boolean;
		/** How many rows `children` renders. */
		shown: number;
		search: string;
		placeholder: string;
		onsearch: (value: string) => void;
		/** Filters beside the search. */
		toolbar?: Snippet;
		/** Takes the place of the toolbar while rows are selected. */
		selection?: Snippet | undefined;
		head: Snippet;
		children: Snippet;
		/** Cells of a row that stands for a loading one. */
		columns: number;
		/** Widths of those cells. The last one repeats. */
		widths?: string[];
		/** How many such rows. */
		loading?: number;
		/** The search or the filters that may hide every row. */
		narrowed: {
			active: boolean;
			clear: () => void;
			by?: 'search' | 'filters';
			title?: string;
			text?: string;
		};
		/** What to show when there is nothing to list at all. */
		empty?: Snippet;
		/** The line under the rows. For more than one line pass `footer`. */
		total?: string | undefined;
		footer?: Snippet | undefined;
	}

	let {
		label,
		things,
		result,
		onretry,
		busy = !result,
		shown,
		search,
		placeholder,
		onsearch,
		toolbar,
		selection,
		head,
		children,
		columns,
		widths = ['w-40', 'w-20'],
		loading = 3,
		narrowed,
		empty,
		total,
		footer,
	}: Props = $props();

	const by = $derived(narrowed.by ?? 'search');
</script>

{#if selection}
	{@render selection()}
{:else}
	<TableToolbar {search} {placeholder} {onsearch}>{@render toolbar?.()}</TableToolbar>
{/if}
<Table
	{label}
	{busy}
	{head}
	state={result && (!result.ok || shown === 0) ? state : undefined}
	footer={footer ?? (total === undefined ? undefined : totalLine)}
>
	{#if !result}
		{#each { length: loading } as _, index (index)}
			<tr>
				{#each { length: columns } as _, cell (cell)}
					<td><Skeleton class={widths[Math.min(cell, widths.length - 1)] ?? ''} /></td>
				{/each}
			</tr>
		{/each}
	{/if}
	{@render children()}
</Table>

{#snippet state()}
	{#if result && !result.ok}
		<TableState title="Unable to load {things}" message={result.message} {onretry} />
	{:else if narrowed.active}
		<Empty
			title={narrowed.title ?? `No matching ${things}`}
			text={narrowed.text ?? `Try another name or clear the ${by}.`}
		>
			<Button variant="outline" onclick={narrowed.clear}>Clear {by}</Button>
		</Empty>
	{:else}
		{@render empty?.()}
	{/if}
{/snippet}

{#snippet totalLine()}
	<Caption role="status">{total}</Caption>
{/snippet}
