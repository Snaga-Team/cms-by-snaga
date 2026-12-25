<script lang="ts">
	import type { SignedInData } from '../../server/handle.ts';
	import type { RoleView } from '../../server/access/roles-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import NotFound from '../NotFound.svelte';
	import RoleEditor from './RoleEditor.svelte';
	import RoleSummary from './RoleSummary.svelte';

	/** The parent makes a new screen for another role. */
	let { handle, data }: { handle: string; data: SignedInData } = $props();

	let result = $state.raw<ApiResult<RoleView>>();
	/** Changes with every load, so the editor starts from the new version. */
	let loads = $state(0);
	async function load() {
		const next = await api('GET', `roles/${handle}`);
		result = next;
		loads++;
	}
	void load();
</script>

{#if !result}
	<PageHeader title="Role" context="Roles" back="/admin/roles" />
	<Card padding={6} aria-busy="true"><Skeleton class="w-60" /></Card>
{:else if result.ok}
	{#key loads}
		{#if result.data.may.edit || result.data.may.permissions}
			<RoleEditor view={result.data} userRoles={data.user.roles} onreload={load} />
		{:else}
			<RoleSummary view={result.data} />
		{/if}
	{/key}
{:else if result.status === 404}
	<NotFound thing="Role" />
{:else}
	<PageHeader title="Role" context="Roles" back="/admin/roles" />
	<Card padding={0}>
		<TableState title="Unable to load the role" message={result.message} onretry={load} />
	</Card>
{/if}
