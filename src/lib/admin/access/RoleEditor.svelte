<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import type { RoleView } from '../../server/access/roles-types.ts';
	import { RoleForm } from './role-form.svelte.ts';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import DeleteRole from './DeleteRole.svelte';
	import RoleContentTab from './RoleContentTab.svelte';
	import NewRole from './RoleForm.svelte';
	import RoleOverviewTab from './RoleOverviewTab.svelte';
	import RoleSectionsTab from './RoleSectionsTab.svelte';
	import RoleTeamTab from './RoleTeamTab.svelte';
	import RoleUsers from './RoleUsers.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		/** Only the start: the parent makes a new editor for a newer version. */
		view: RoleView;
		userRoles: string[];
		onreload: () => Promise<void>;
	}
	let { view, userRoles, onreload }: Props = $props();
	const form = new RoleForm(initially(() => view));
	const { handle, may, users } = form;

	const tabs = [
		{ value: 'overview', label: 'Overview' },
		{ value: 'content', label: 'Content' },
		{ value: 'sections', label: 'Sections' },
		{ value: 'team', label: 'Team' },
	];
	const wanted = $derived(page.url.searchParams.get('tab'));
	const tab = $derived(tabs.find(({ value }) => value === wanted)?.value ?? 'overview');
	const showTab = (value: string) => goto(`?tab=${value}`, { reset: false, replace: true });

	let copying = $state(false);
	let showUsers = $state(false);
	let deletion = $state<DeleteRole>();

	async function save() {
		const result = await form.save();
		if (!result) return;
		if (!result.ok) {
			if (result.errors.length > 0) {
				await showTab('overview');
				document.getElementById(`role-${result.errors[0]!.handle}`)?.focus();
			}
			return;
		}
		toast.success('Role saved');
		// The menu on the left may have changed too.
		if (userRoles.includes(handle)) await invalidateAll();
	}
</script>

<PageHeader title={form.stored.role.title} context="Roles" back="/admin/roles">
	<p class="self-center text-xs text-muted-foreground" role="status">
		{form.saving ? 'Saving…' : form.dirty ? 'Unsaved changes' : ''}
	</p>
	{#if may.copy || may.remove}
		<ActionsMenu label="Role actions" variant="outline">
			{#if may.copy}
				<MenuItem onSelect={() => (copying = true)}>Duplicate</MenuItem>
			{/if}
			{#if may.remove}
				<MenuItem danger onSelect={() => deletion?.ask()}>Delete</MenuItem>
			{/if}
		</ActionsMenu>
	{/if}
	<Button variant="outline" onclick={() => form.discard()} disabled={!form.dirty || form.saving}>
		Discard
	</Button>
	<Button onclick={save} disabled={!form.dirty || form.saving}>Save changes</Button>
</PageHeader>

{#if form.failure && form.failure.errors.length === 0}
	<div class="mb-5">
		<Alert title="Your changes are not saved">
			<p>{form.failure.message}</p>
			{#if form.failure.status === 409}
				<p>Load the new version and make your changes again.</p>
				<Button variant="outline" size="sm" class="mt-2" onclick={onreload}>
					Load new version
				</Button>
			{/if}
		</Alert>
	</div>
{/if}

<Tabs label="Role" value={tab} {tabs} onchange={showTab}>
	<div class="flex flex-col gap-5">
		{#if form.locked && tab !== 'overview'}
			<Alert variant="info">
				Your role allows renaming this role, not changing its permissions.
			</Alert>
		{/if}
		{#if tab === 'overview'}
			<RoleOverviewTab {form} onviewusers={() => (showUsers = true)} />
		{:else if tab === 'content'}
			<RoleContentTab {form} />
		{:else if tab === 'sections'}
			<RoleSectionsTab {form} />
		{:else}
			<RoleTeamTab {form} />
		{/if}
	</div>
</Tabs>

{#if copying}
	<NewRole bind:open={copying} sources={[{ handle, ...form.stored.role }]} copyOf={handle} />
{/if}
<RoleUsers bind:open={showUsers} role={{ handle, title: form.stored.role.title }} />
<DeleteRole
	bind:this={deletion}
	role={{ handle, title: form.stored.role.title, users }}
	ondeleted={() => {
		form.removed = true;
		void goto('/admin/roles');
	}}
/>
<LeaveGuard dirty={form.dirty} thing="role" stays={(to) => to.pathname === page.url.pathname} />
