<script lang="ts">
	import type { GroupView } from '../../server/access/groups-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Badge from '../ui/Badge.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import GroupEditor from './GroupEditor.svelte';
	import GroupMembers from './GroupMembers.svelte';
	import NotFound from '../NotFound.svelte';

	/** The parent makes a new screen for another group. */
	let { handle }: { handle: string } = $props();

	const back = '/admin/roles?tab=groups';
	let result = $state.raw<ApiResult<GroupView>>();
	/** Changes with every load, so the editor starts from the new version. */
	let loads = $state(0);
	async function load() {
		const next = await api('GET', `groups/${encodeURIComponent(handle)}`);
		result = next;
		loads++;
	}
	void load();
</script>

{#if !result}
	<PageHeader title="Group" context="Groups" {back} />
	<Card padding={6} aria-busy="true"><Skeleton class="w-60" /></Card>
{:else if result.ok}
	{#key loads}
		{#if result.data.may.edit || result.data.people}
			<GroupEditor view={result.data} {back} onreload={load} />
		{:else}
			<PageHeader title={result.data.name} context="Groups" {back} />
			<Card as="section" padding={6}>
				<div class="flex items-center justify-between gap-4">
					<h2 class="font-display text-2xl font-semibold">Group details</h2>
					<Badge class="border-transparent bg-secondary">Read only</Badge>
				</div>
				<dl
					class="mt-4 flex flex-col gap-4 [&_dd]:mt-1.5 [&_dd]:text-base [&_dd]:font-medium [&_dt]:text-muted-foreground"
				>
					<div>
						<dt>Description</dt>
						<dd class="wrap-anywhere">{result.data.description || '—'}</dd>
					</div>
					<div>
						<dt>Roles represented</dt>
						<dd>{result.data.roles.join(', ') || '—'}</dd>
					</div>
				</dl>
				<div class="mt-4 border-t pt-4"><GroupMembers members={result.data.members} /></div>
			</Card>
		{/if}
	{/key}
{:else if result.status === 404}
	<NotFound thing="Group" />
{:else}
	<PageHeader title="Group" context="Groups" {back} />
	<Card padding={0}>
		<TableState title="Unable to load the group" message={result.message} onretry={load} />
	</Card>
{/if}
