<script lang="ts">
	import { goto } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import type { FormList } from '../../server/forms/forms-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';
	import ResourceList from '../ui/ResourceList.svelte';
	import Button from '../ui/Button.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import FormUses from './FormUses.svelte';
	import NewForm from './NewForm.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowLink from '../ui/RowLink.svelte';

	let result = $state.raw<ApiResult<FormList>>();
	let search = $state('');
	/** Handle of the form to copy, empty for a blank one. */
	let creating = $state<string>();
	let uses = $state<FormUses>();

	const all = $derived(result?.ok ? result.data.rows : []);
	const mayManage = $derived(result?.ok === true && result.data.mayManage);
	const rows = $derived(
		all.filter(({ title, handle }) =>
			`${title}\n${handle}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const seesSubmissions = $derived(result?.ok === true && result.data.seesSubmissions);
	const columns = $derived(3 + (mayManage ? 1 : 0) + (seesSubmissions ? 2 : 0));

	async function load() {
		result = await api('GET', 'forms');
	}
	$effect(() => {
		void changes.forms;
		void load();
	});
</script>

<PageHeader title="Forms" context="Tools">
	<ActionsMenu label="Section actions" variant="outline">
		<MenuItem onSelect={() => void goto('?view=deleted')}>Deleted forms</MenuItem>
	</ActionsMenu>
	{#if mayManage}
		<Button onclick={() => (creating = '')}>
			<Plus aria-hidden="true" />
			New form
		</Button>
	{/if}
</PageHeader>
<ResourceList
	label="Forms"
	things="forms"
	{result}
	onretry={load}
	shown={rows.length}
	{search}
	placeholder="Search forms…"
	onsearch={(value) => (search = value)}
	{columns}
	narrowed={{ active: !!search, clear: () => (search = '') }}
	total={result?.ok ? count(rows.length, 'form') : undefined}
>
	{#snippet head()}
		<th>Title</th>
		<th>Fields</th>
		{#if seesSubmissions}<th>Submissions</th>{/if}
		{#if mayManage}<th>Email notifications</th>{/if}
		{#if seesSubmissions}<th>Last submission</th>{/if}
		<th><span class="sr-only">Actions</span></th>
	{/snippet}
	{#each rows as row (row.handle)}
		<tr class="relative hover:bg-secondary">
			<td class="w-1/3">
				<RowLink href="/admin/forms/{row.handle}" class="font-medium">
					{row.title}
				</RowLink>
				<p class="font-mono text-xs text-muted-foreground">{row.handle}</p>
			</td>
			<td>{row.fields}</td>
			{#if seesSubmissions}<td>{row.submissions}</td>{/if}
			{#if row.recipients}
				<td class="text-muted-foreground">{row.recipients.join(', ') || 'Off'}</td>
			{/if}
			{#if seesSubmissions}
				<Caption as="td">
					{row.last ? formatAgo(row.last) : '—'}
				</Caption>
			{/if}
			<!-- Above the link of the row. -->
			<td class="relative z-1 w-12">
				<ActionsMenu label="Actions for {row.title}">
					<MenuItem onSelect={() => void goto(`/admin/forms/${row.handle}`)}>
						{mayManage ? 'Edit' : 'Open'}
					</MenuItem>
					{#if seesSubmissions}
						<MenuItem onSelect={() => void goto(`/admin/forms/${row.handle}/submissions`)}>
							View submissions
						</MenuItem>
					{/if}
					<MenuItem onSelect={() => uses?.show(row)}>View usage</MenuItem>
					{#if mayManage}
						<MenuItem onSelect={() => (creating = row.handle)}>Copy</MenuItem>
						<MenuItem danger onSelect={() => uses?.ask(row)}>Delete</MenuItem>
					{/if}
				</ActionsMenu>
			</td>
		</tr>
	{/each}
	{#snippet empty()}
		<Empty title="No forms yet" text="A form collects answers of visitors: requests, sign-ups.">
			{#if mayManage}
				<Button variant="outline" onclick={() => (creating = '')}>New form</Button>
			{/if}
		</Empty>
	{/snippet}
</ResourceList>

{#if creating !== undefined}
	<NewForm
		bind:open={() => true, (open) => !open && (creating = undefined)}
		forms={all}
		copyOf={creating}
	/>
{/if}
<FormUses bind:this={uses} ondeleted={() => document.getElementById('main')?.focus()} />
