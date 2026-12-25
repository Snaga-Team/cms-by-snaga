<script lang="ts">
	import type { RoleView } from '../../server/access/roles-types.ts';
	import { actionLabels, siteNames } from './roles.ts';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Table from '../ui/Table.svelte';
	import RoleUsers from './RoleUsers.svelte';

	/** The page of the built-in role, and of any role for those who may only look. */
	let { view }: { view: RoleView } = $props();
	const { role } = $derived(view);
	let showUsers = $state(false);
</script>

<PageHeader title={role.title} context="Roles" back="/admin/roles">
	{#if view.may.viewUsers}
		<Button variant="outline" onclick={() => (showUsers = true)}>View users</Button>
	{/if}
</PageHeader>
<Card as="section" padding={6}>
	<div class="flex items-center justify-between gap-4">
		<h2 class="font-display text-2xl font-semibold">Access summary</h2>
		<Badge class="border-transparent bg-secondary">
			{view.builtIn ? 'Full access' : 'Read only'}
		</Badge>
	</div>
	{#if role.description}<p class="mt-3 text-muted-foreground">{role.description}</p>{/if}
	{#if !view.builtIn}
		<dl class="my-4">
			<dt class="text-muted-foreground">Sites</dt>
			<dd class="mt-1.5 text-base font-medium">{siteNames(role.sites, view.sites)}</dd>
		</dl>
		{#if view.collections.length > 0}
			<Table label="Collection permissions" plain>
				{#snippet head()}
					<th>Collection</th>
					<th>Allowed actions</th>
				{/snippet}
				{#each view.collections as { handle, title } (handle)}
					<tr>
						<td class="font-medium">{title}</td>
						<td class="text-muted-foreground">
							{(role.collections[handle] ?? []).map((name) => actionLabels[name]).join(', ')}
						</td>
					</tr>
				{/each}
			</Table>
		{/if}
		{#if !role.sections.collections}
			<p class="mt-4 text-muted-foreground">
				The Collections section is closed, so this role does not open any entries.
			</p>
		{/if}
		<p class="mt-4 text-muted-foreground">You can view this role but not change it.</p>
	{/if}
</Card>
<RoleUsers bind:open={showUsers} role={{ handle: view.handle, title: role.title }} />
