<script lang="ts">
	import type { RoleUser } from '../../server/access/roles-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';

	interface Props {
		open: boolean;
		role: { handle: string; title: string };
		/** The dialog explains why the role cannot be deleted. */
		blocking?: boolean;
	}
	let { open = $bindable(), role, blocking = false }: Props = $props();

	let result = $state<ApiResult<RoleUser[]>>();
	async function load() {
		result = undefined;
		result = await api('GET', `roles/${role.handle}/users`);
	}
	$effect(() => {
		if (open) void load();
	});
	const users = $derived(result?.ok ? result.data : undefined);
	const amount = $derived(users && count(users.length, 'user'));
</script>

<Dialog
	bind:open
	title={blocking ? 'This role is still assigned' : `Users with ${role.title}`}
	description={blocking
		? `Reassign its users and revoke its invitations before deleting ${role.title}.`
		: (amount ?? 'Loading…')}
>
	{#if !result}
		<Skeleton class="h-10 w-60" />
	{:else if !result.ok}
		<!-- Without the right to see the users the text above is all there is to say. -->
		{#if result.status !== 403}
			<Alert title="Unable to load users">
				<p>{result.message}</p>
				<Button variant="outline" size="sm" class="mt-2" onclick={load}>Retry</Button>
			</Alert>
		{/if}
	{:else}
		<ul class="flex flex-col gap-6">
			{#each result.data as user (user.id)}
				<li class="flex items-center justify-between gap-4">
					<div class="min-w-0">
						<p class="truncate text-muted-foreground">{user.email}</p>
						{#if user.name}<p class="truncate text-base font-medium">{user.name}</p>{/if}
					</div>
					<Badge class="border-transparent bg-secondary">
						{user.invited ? 'Invited' : 'Active'}
					</Badge>
				</li>
			{:else}
				<li class="text-muted-foreground">Nobody has this role yet.</li>
			{/each}
		</ul>
	{/if}
	{#snippet footer()}
		<Button data-autofocus onclick={() => (open = false)}>Done</Button>
	{/snippet}
</Dialog>
