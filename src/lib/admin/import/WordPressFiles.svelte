<script lang="ts">
	import type { WpImportList, WpImportRow } from '../../server/import/wordpress/wordpress-types.ts';
	import { toast } from 'svelte-sonner';
	import { api, type ApiResult } from '../api.ts';
	import { count, formatAgo } from '../format.ts';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Caption from '../ui/Caption.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import { forgetChoice } from './kept-choice.ts';

	/** The exports that were uploaded in the last days. */
	interface Props {
		result: ApiResult<WpImportList> | undefined;
		onretry: () => void;
	}
	let { result, onretry }: Props = $props();

	let search = $state('');
	let deleting = $state(false);
	let chosen = $state.raw<WpImportRow>();

	const nameOf = ({ files }: WpImportRow) =>
		`${files[0]}${files.length > 1 ? ` and ${files.length - 1} more` : ''}`;

	async function remove({ id }: WpImportRow) {
		const answer = await api('DELETE', `import/wordpress/${id}`);
		if (!answer.ok) {
			return void toast.error('The export was not deleted', { description: answer.message });
		}
		forgetChoice(id);
		toast.success('Export deleted');
		onretry();
	}

	const states: Record<WpImportRow['state'], string> = {
		uploading: 'Uploading',
		reading: 'Reading',
		read: 'Read',
		refused: 'Not accepted',
	};
	const list = $derived(result?.ok ? result.data : undefined);
	const rows = $derived(
		list?.rows.filter(({ files }) =>
			files.join('\n').toLowerCase().includes(search.trim().toLowerCase()),
		) ?? [],
	);
</script>

<ResourceList
	label="Uploaded exports"
	things="exports"
	{result}
	{onretry}
	shown={rows.length}
	{search}
	placeholder="Search files…"
	onsearch={(value) => (search = value)}
	columns={5}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	total={list ? count(rows.length, 'export') : undefined}
>
	{#snippet head()}
		<th>File</th>
		<th>Status</th>
		<th>Can move</th>
		<th>Uploaded</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each rows as row (row.id)}
		<tr class="relative hover:bg-secondary">
			<td class="w-1/2 max-w-80 truncate">
				<RowLink href="/admin/import/wordpress/{row.id}" class="font-medium">
					{nameOf(row)}
				</RowLink>
				<Caption>WordPress{row.by ? ` · ${row.by}` : ''}</Caption>
			</td>
			<td><Badge>{states[row.state]}</Badge></td>
			<td>{row.state === 'read' ? `${row.ready} of ${row.total}` : '—'}</td>
			<Caption as="td">{formatAgo(row.created)}</Caption>
			<td class="w-0">
				{#if row.state !== 'reading'}
					<div class="relative z-1 flex justify-end">
						<ActionsMenu label="Actions for {nameOf(row)}">
							<MenuItem
								danger
								onSelect={() => {
									chosen = row;
									deleting = true;
								}}
							>
								Delete export
							</MenuItem>
						</ActionsMenu>
					</div>
				{/if}
			</td>
		</tr>
	{/each}
</ResourceList>

<AlertDialog
	bind:open={deleting}
	title="Delete this export?"
	description="The uploaded files and what was found in them are deleted. The site does not change."
	confirm="Delete"
	destructive
	onconfirm={() => chosen && void remove(chosen)}
/>
