<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type {
		BlueprintList,
		BlueprintRow,
		BlueprintView,
	} from '../../server/blueprints/blueprint-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { blueprintGroups, groupOf, ownerPath, usesOf } from './blueprint-place.ts';
	import { count, formatAgo } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import BlueprintTabs from './BlueprintTabs.svelte';
	import BlueprintYaml from './BlueprintYaml.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	let result = $state.raw<ApiResult<BlueprintList>>();
	let search = $state('');
	let yaml = $state.raw<BlueprintView>();
	let usage = $state.raw<BlueprintRow>();

	const rows = $derived(
		(result?.ok ? result.data.rows : []).filter(({ title, path, ownerTitle }) =>
			`${title}\n${path}\n${ownerTitle}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const groups = $derived(
		blueprintGroups
			.map((name) => ({
				name,
				rows: rows.filter(({ area, owner }) => groupOf(area, owner) === name),
			}))
			.filter(({ rows }) => rows.length > 0),
	);
	const hrefOf = ({ area, owner }: BlueprintRow) => `/admin/blueprints/${area}/${owner}`;

	async function load() {
		result = undefined;
		result = await api('GET', 'blueprints');
	}
	void load();
	async function showYaml({ area, owner, title }: BlueprintRow) {
		const answer = await api('GET', `blueprints/${area}/${owner}`);
		if (answer.ok) yaml = answer.data;
		else toast.error(`Unable to open ${title}`, { description: answer.message });
	}
</script>

<PageHeader title="Blueprints" context="Structure" />
<ResourceList
	label="Blueprints"
	things="blueprints"
	{result}
	onretry={load}
	shown={rows.length}
	{search}
	placeholder="Search blueprints…"
	onsearch={(value) => (search = value)}
	columns={5}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	loading={5}
	total={result?.ok ? count(rows.length, 'blueprint') : undefined}
>
	{#snippet toolbar()}
		<BlueprintTabs current="blueprints" />
	{/snippet}
	{#snippet head()}
		<th>Title</th>
		<th>Owner</th>
		<th>Fields</th>
		<th>Updated</th>
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each groups as group (group.name)}
		<tr class="bg-linear-to-r from-primary/10 to-transparent">
			<Caption as="th" tracked tone="primary" class="h-10" colspan="5" scope="rowgroup">
				{group.name}
			</Caption>
		</tr>
		{#each group.rows as row (hrefOf(row))}
			<tr class="relative hover:bg-secondary">
				<td class="w-1/4">
					<RowLink href={hrefOf(row)} class="font-medium">
						{row.title}
					</RowLink>
					<p class="font-mono text-xs text-muted-foreground">{row.path}</p>
				</td>
				<td class="w-1/2 text-muted-foreground">{row.ownerTitle}</td>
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
						<MenuItem onSelect={() => void goto(hrefOf(row))}>
							{result?.ok && result.data.mayManage ? 'Edit' : 'Open'}
						</MenuItem>
						<MenuItem onSelect={() => void showYaml(row)}>View YAML</MenuItem>
						<MenuItem onSelect={() => (usage = row)}>View usage</MenuItem>
					</ActionsMenu>
				</td>
			</tr>
		{/each}
	{/each}
	{#snippet empty()}
		<Empty
			title="No blueprints yet"
			text="A blueprint appears with its collection, taxonomy, global set or menu."
		/>
	{/snippet}
</ResourceList>

{#if yaml}
	<BlueprintYaml
		bind:open={() => yaml !== undefined, (open) => !open && (yaml = undefined)}
		file={yaml.path}
		saved={yaml.yaml}
	/>
{/if}
{#if usage}
	{const { area, owner, ownerTitle, uses, title } = $derived(usage)}
	<Dialog
		bind:open={() => usage !== undefined, (open) => !open && (usage = undefined)}
		title="Usage of {title}"
	>
		<dl class="flex flex-col gap-3 *:flex *:justify-between *:gap-4">
			<div>
				<dt class="text-muted-foreground">{groupOf(area, owner)}</dt>
				<dd>{ownerTitle}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Content</dt>
				<dd>{usesOf(area, owner, uses)}</dd>
			</div>
		</dl>
		{#snippet footer()}
			<Button variant="outline" onclick={() => (usage = undefined)}>Close</Button>
			<Button href={ownerPath(area, owner)}>Open {ownerTitle}</Button>
		{/snippet}
	</Dialog>
{/if}
