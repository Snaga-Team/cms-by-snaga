<!-- The places that use a file, a page at a time. -->
<script lang="ts">
	import { adminPath } from '../../admin-path.ts';
	import type { UseRow } from '../../server/assets/uses.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Table from '../ui/Table.svelte';

	interface Props {
		uses: UseRow[];
		/** Kept by the window: the steps show the same page. */
		page: number;
		/** The window holds work that leaving would lose. */
		newTab?: boolean;
	}
	let { uses, page = $bindable(), newTab = false }: Props = $props();
	const PER_PAGE = 10;

	const href = ({ collection, key, locale, field }: UseRow) =>
		`/admin/${adminPath(collection, key)}?${new URLSearchParams({ locale, field })}`;
</script>

<Table label="Uses" plain footer={uses.length > PER_PAGE ? pager : undefined}>
	{#snippet head()}
		<th>Source</th>
		<th>Locale</th>
		<th>Version</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each uses.slice(page * PER_PAGE, (page + 1) * PER_PAGE) as use (`${use.collection}/${use.key}/${use.locale}/${use.version}/${use.field}`)}
		<tr>
			<td class="w-full max-w-0 min-w-28">
				<p class="truncate" title="{use.title} · {use.label}">{use.title} · {use.label}</p>
			</td>
			<td>{use.locale.toUpperCase()}</td>
			<td>{use.version === 'live' ? 'Published' : 'Draft'}</td>
			<td>
				<Button
					variant="ghost"
					size="sm"
					href={href(use)}
					target={newTab ? '_blank' : undefined}
					aria-label="Open {use.title}"
				>
					Open
				</Button>
			</td>
		</tr>
	{/each}
</Table>

{#snippet pager()}
	<Caption role="status">
		{page * PER_PAGE + 1}–{Math.min(uses.length, (page + 1) * PER_PAGE)} of {uses.length}
	</Caption>
	<div class="flex gap-2">
		<Button variant="outline" size="sm" disabled={page === 0} onclick={() => page--}>
			Previous
		</Button>
		<Button
			variant="outline"
			size="sm"
			disabled={(page + 1) * PER_PAGE >= uses.length}
			onclick={() => page++}
		>
			Next
		</Button>
	</div>
{/snippet}
