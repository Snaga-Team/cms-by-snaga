<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { SessionRow } from '../../server/utilities/utilities-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { deviceName } from './devices.ts';
	import { count, formatAgo } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Table from '../ui/Table.svelte';
	import TableState from '../ui/TableState.svelte';

	let rows = $state.raw<SessionRow[]>();
	let message = $state('');
	let isRestricted = $state(false);
	let busy = $state(false);
	let chosen = $state.raw<SessionRow>();
	let asks = $state(false);
	let title = $state<HTMLElement>();

	function take(result: ApiResult<SessionRow[]>) {
		message = result.ok ? '' : result.message;
		if (result.ok) rows = result.data;
		// Names of people must not stay on the screen without the right to see them.
		isRestricted = !result.ok && result.status === 404;
		if (isRestricted) rows = undefined;
	}
	async function load() {
		busy = true;
		take(await api('GET', 'utilities/sessions'));
		busy = false;
	}
	void load();

	async function end({ id, userName }: SessionRow) {
		busy = true;
		const result = await api('DELETE', `utilities/sessions/${id}`);
		busy = false;
		if (result.ok) {
			take(result);
			toast.success(`Session of ${userName} ended`);
			// The button that had the focus is gone with its row.
			title?.focus();
			return;
		}
		// It can have ended by itself, or the right is gone: the list tells which.
		await load();
		if (!isRestricted) toast.error('The session was not ended', { description: result.message });
	}
</script>

<Card as="section" aria-labelledby="sessions-title">
	<h2
		bind:this={title}
		id="sessions-title"
		tabindex="-1"
		class="text-base font-semibold outline-none"
	>
		Active sessions
	</h2>
	{#if isRestricted}
		<div class="mt-4">
			<Alert title="Session access removed">Your own session is still active.</Alert>
		</div>
	{:else}
		<Caption tracked class="my-4" role="status">
			{rows ? count(rows.length, 'active session') : 'Loading…'}
		</Caption>
		{#snippet waiting()}
			{#if message}
				<TableState title="Sessions could not be loaded" {message} onretry={load} />
			{:else}
				<div class="p-3"><Skeleton class="h-16 w-full" /></div>
			{/if}
		{/snippet}
		<Table label="Active sessions" plain {busy} {...message || !rows ? { state: waiting } : {}}>
			{#snippet head()}
				<th scope="col">User</th>
				<th scope="col">Device</th>
				<th scope="col">Last used</th>
				<th scope="col"><span class="sr-only">Actions</span></th>
			{/snippet}
			{#each rows ?? [] as row (row.id)}
				<tr>
					<th scope="row">{row.userName}</th>
					<td>{deviceName(row.userAgent)}</td>
					<td>{formatAgo(row.seen)}</td>
					<td class="text-right">
						{#if row.isCurrent}
							<Badge>This session</Badge>
						{:else if row.mayEnd}
							<Button
								variant="outline"
								size="sm"
								disabled={busy}
								aria-label="End session of {row.userName}, {deviceName(row.userAgent)}"
								onclick={() => {
									chosen = row;
									asks = true;
								}}
							>
								End session
							</Button>
						{/if}
					</td>
				</tr>
			{/each}
		</Table>
		<Button variant="outline" class="mt-4" disabled={busy} onclick={load}>Refresh</Button>
	{/if}
</Card>

<AlertDialog
	bind:open={asks}
	title="End the session of {chosen?.userName}?"
	description="{chosen &&
		`${deviceName(chosen.userAgent)}, last used: ${formatAgo(chosen.seen).toLowerCase()}. `}Changes that are not saved there can be lost. The person will have to sign in again."
	confirm="End session"
	destructive
	onconfirm={() => chosen && void end(chosen)}
/>
