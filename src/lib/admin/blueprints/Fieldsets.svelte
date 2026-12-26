<script lang="ts">
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import { toast } from 'svelte-sonner';
	import type {
		BlueprintView,
		FieldsetList,
		FieldsetRow,
	} from '../../server/blueprints/blueprint-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { builderPath } from './blueprint-place.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import BlueprintTabs from './BlueprintTabs.svelte';
	import BlueprintYaml from './BlueprintYaml.svelte';
	import DeleteFieldset from './DeleteFieldset.svelte';
	import FieldsetUsage from './FieldsetUsage.svelte';
	import NewFieldset from './NewFieldset.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	let result = $state.raw<ApiResult<FieldsetList>>();
	let search = $state('');
	let filter = $state<'all' | 'used' | 'unused'>('all');
	const filters = [
		{ value: 'all', label: 'All' },
		{ value: 'used', label: 'Used' },
		{ value: 'unused', label: 'Unused' },
	] as const;

	let creating = $state.raw<{ title?: string; source?: string }>();
	let yaml = $state.raw<BlueprintView>();
	let usage = $state<string>();
	let deleting = $state.raw<FieldsetRow>();

	const mayManage = $derived(result?.ok === true && result.data.mayManage);
	const isUsed = ({ blueprints, fieldsets }: FieldsetRow) => blueprints + fieldsets > 0;
	const usedBy = ({ blueprints, fieldsets }: FieldsetRow) =>
		[blueprints && count(blueprints, 'blueprint'), fieldsets && count(fieldsets, 'fieldset')]
			.filter(Boolean)
			.join(', ') || 'Not used';
	const rows = $derived(
		(result?.ok ? result.data.rows : []).filter(
			(row) =>
				(filter === 'all' || isUsed(row) === (filter === 'used')) &&
				`${row.title}\n${row.path}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	async function load() {
		result = await api('GET', 'blueprints/fieldsets');
	}
	void load();
	async function showYaml({ handle, title }: FieldsetRow) {
		const answer = await api('GET', `blueprints/fieldsets/${handle}`);
		if (answer.ok) yaml = answer.data;
		else toast.error(`Unable to open ${title}`, { description: answer.message });
	}
</script>

<PageHeader title="Blueprints" context="Structure">
	{#if mayManage}
		<Button onclick={() => (creating = {})}>
			<Plus aria-hidden="true" />
			New fieldset
		</Button>
	{/if}
</PageHeader>
<ResourceList
	label="Fieldsets"
	things="fieldsets"
	{result}
	onretry={load}
	shown={rows.length}
	{search}
	placeholder="Search fieldsets…"
	onsearch={(value) => (search = value)}
	columns={5}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	loading={5}
	footer={result?.ok ? footer : undefined}
>
	{#snippet toolbar()}
		<div role="group" aria-label="Use" class="flex gap-1">
			{#each filters as { value, label } (value)}
				<button
					type="button"
					aria-pressed={filter === value}
					onclick={() => (filter = value)}
					class="h-8 cursor-pointer border-b-2 border-transparent px-1.5 font-medium text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
				>
					{label}
				</button>
			{/each}
		</div>
		<BlueprintTabs current="fieldsets" />
	{/snippet}
	{#snippet head()}
		<th>Title</th>
		<th>Used by</th>
		<th>Fields</th>
		<th>Updated</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each rows as row (row.handle)}
		{const href = $derived(builderPath('fieldsets', row.handle))}
		<tr class="relative hover:bg-secondary">
			<td class="w-1/3">
				<RowLink {href} class="font-medium">
					{row.title}
				</RowLink>
				<p class="font-mono text-xs text-muted-foreground">{row.path}</p>
			</td>
			<td class="w-1/3 text-muted-foreground">{usedBy(row)}</td>
			<td>
				{#if row.fields === undefined}
					<span class="text-danger-text">Has mistakes</span>
				{:else}{row.fields}{/if}
			</td>
			<Caption as="td">
				{row.updated ? formatAgo(row.updated) : '—'}
			</Caption>
			<!-- Above the link of the row. -->
			<td class="relative z-1 w-12">
				<ActionsMenu label="Actions for {row.title}">
					<MenuItem onSelect={() => void goto(href)}>
						{mayManage ? 'Edit' : 'Open'}
					</MenuItem>
					<MenuItem onSelect={() => (usage = row.handle)}>View usage</MenuItem>
					<MenuItem onSelect={() => void showYaml(row)}>View YAML</MenuItem>
					{#if mayManage}
						<MenuItem
							disabled={row.fields === undefined}
							onSelect={() => (creating = { title: `${row.title} copy`, source: row.handle })}
						>
							Duplicate
						</MenuItem>
						<MenuItem danger onSelect={() => (deleting = row)}>Delete</MenuItem>
					{/if}
				</ActionsMenu>
			</td>
		</tr>
	{/each}
	{#snippet empty()}
		<Empty
			title="No fieldsets yet"
			text="A fieldset holds fields that several blueprints share, such as an address."
		/>
	{/snippet}
</ResourceList>

{#if creating}
	<NewFieldset
		bind:open={() => creating !== undefined, (open) => !open && (creating = undefined)}
		{...creating}
		oncreated={({ handle }) => void goto(builderPath('fieldsets', handle))}
	/>
{/if}
{#if yaml}
	<BlueprintYaml
		bind:open={() => yaml !== undefined, (open) => !open && (yaml = undefined)}
		file={yaml.path}
		saved={yaml.yaml}
	/>
{/if}
{#if usage}
	<FieldsetUsage
		bind:open={() => usage !== undefined, (open) => !open && (usage = undefined)}
		handle={usage}
	/>
{/if}
{#if deleting}
	<DeleteFieldset
		bind:open={() => deleting !== undefined, (open) => !open && (deleting = undefined)}
		handle={deleting.handle}
		title={deleting.title}
		ondeleted={load}
	/>
{/if}

{#snippet footer()}
	<Caption role="status">
		{count(rows.length, 'fieldset')}
	</Caption>
{/snippet}
