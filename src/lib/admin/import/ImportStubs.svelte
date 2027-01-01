<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type {
		ImportReport,
		ImportView,
		StubGroup,
		StubRemoval,
	} from '../../server/import/import-types.ts';
	import { apiAs, type ApiResult } from '../api.ts';
	import { count } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Table from '../ui/Table.svelte';

	interface Props {
		view: ImportView;
		report: ImportReport;
		/** Nothing can be changed now. */
		busy: boolean;
		/** After a removal, the numbers of the report have changed. */
		onchanged: () => Promise<void>;
	}
	let { view, report, busy, onchanged }: Props = $props();

	let groups = $state.raw<StubGroup[]>([]);
	let removing = $state<string>();

	async function load() {
		const answer: ApiResult<StubGroup[]> = await apiAs('GET', `import/${view.id}/stubs`);
		if (answer.ok) groups = answer.data;
	}
	// Again when the report changes: a stub can be removed in an entry meanwhile.
	$effect(() => {
		void report;
		void load();
	});

	async function remove(group: StubGroup) {
		removing = group.key;
		const answer: ApiResult<StubRemoval> = await apiAs('POST', `import/${view.id}/stubs`, {
			key: group.key,
		});
		removing = undefined;
		if (!answer.ok) return void toast.error(answer.message);
		const { removed, failed } = answer.data;
		if (failed.length > 0) {
			toast.error(
				`${count(failed.length, 'entry', 'entries')} changed meanwhile and kept the block`,
			);
		}
		if (removed > 0) toast.success(`Removed from ${count(removed, 'entry', 'entries')}`);
		await Promise.all([onchanged(), load()]);
	}
</script>

{#if groups.length > 0}
	<Card as="section" class="mt-8">
		<h2 class="text-lg font-medium">Blocks that did not move</h2>
		<p class="mt-1 text-muted-foreground">
			These entries stay drafts until the block is gone from their text. Remove it once the block is
			handled by hand, or to publish the text without it.
		</p>
		<div class="mt-4">
			<Table label="Blocks that did not move">
				{#snippet head()}
					<th>Block</th>
					<th>Source</th>
					<th>Entries</th>
					<th><span class="sr-only">Action</span></th>
				{/snippet}
				{#each groups as group (group.key)}
					<tr class="hover:bg-secondary">
						<td class="break-words !whitespace-normal">{group.name}</td>
						<td class="max-w-md truncate font-mono text-muted-foreground" title={group.source}>
							{group.source.slice(0, 120)}
						</td>
						<td>{count(group.entries, 'entry', 'entries')}</td>
						<td class="text-right">
							{#if report.may.stubs}
								<Button
									variant="outline"
									size="sm"
									disabled={busy || removing !== undefined}
									onclick={() => void remove(group)}
								>
									Remove from {group.entries}
								</Button>
							{/if}
						</td>
					</tr>
				{/each}
				{#snippet footer()}
					<Caption>{count(groups.length, 'block')} in {view.file}</Caption>
				{/snippet}
			</Table>
		</div>
	</Card>
{/if}
