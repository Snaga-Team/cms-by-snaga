<script lang="ts">
	import type { SignedInData } from '../../server/handle.ts';
	import type { UserView } from '../../server/access/users-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Badge from '../ui/Badge.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import NotFound from '../NotFound.svelte';
	import UserEditor from './UserEditor.svelte';

	/** The parent makes a new screen for another user. */
	let { id, data }: { id: string; data: SignedInData } = $props();

	let result = $state.raw<ApiResult<UserView>>();
	async function load() {
		result = undefined;
		result = await api('GET', `users/${encodeURIComponent(id)}`);
	}
	void load();
</script>

{#if !result}
	<PageHeader title="User" context="Users" back="/admin/users" />
	<Card padding={6} aria-busy="true"><Skeleton class="w-60" /></Card>
{:else if result.ok && (Object.values(result.data.may).includes(true) || result.data.groupChoices)}
	<UserEditor view={result.data} me={data.user.id} />
{:else if result.ok}
	<PageHeader title={result.data.name} context="Users" back="/admin/users" />
	<Card as="section" padding={6}>
		<div class="flex items-center justify-between gap-4">
			<h2 class="font-display text-2xl font-semibold">Team profile</h2>
			<Badge class="border-transparent bg-secondary">Read only</Badge>
		</div>
		<dl
			class="mt-4 grid gap-4 md:grid-cols-2 [&_dd]:mt-1.5 [&_dd]:text-base [&_dd]:font-medium [&_dt]:text-muted-foreground"
		>
			<div>
				<dt>Role</dt>
				<dd>{result.data.roles.map(({ title }) => title).join(', ') || 'No role'}</dd>
			</div>
			{#if result.data.groups}
				<div>
					<dt>Groups</dt>
					<dd>{result.data.groups.map(({ name }) => name).join(', ') || 'None'}</dd>
				</div>
			{/if}
			{#if result.data.private}
				<div>
					<dt>Email</dt>
					<dd class="wrap-anywhere">{result.data.private.email}</dd>
				</div>
			{/if}
		</dl>
		<p class="mt-4 text-muted-foreground">You can view this account but not change it.</p>
	</Card>
{:else if result.status === 404}
	<NotFound thing="User" />
{:else}
	<PageHeader title="User" context="Users" back="/admin/users" />
	<Card padding={0}>
		<TableState title="Unable to load the user" message={result.message} onretry={load} />
	</Card>
{/if}
