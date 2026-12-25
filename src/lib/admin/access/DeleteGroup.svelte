<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { GroupView } from '../../server/access/groups-types.ts';
	import { api } from '../api.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';

	let { ondeleted }: { ondeleted: () => void } = $props();

	let group = $state.raw<GroupView>();
	let confirming = $state(false);

	const loss = $derived(
		!group?.users
			? 'This group has no members.'
			: group.users === 1
				? 'Its 1 membership will be removed. The account, role or invitation stays.'
				: `All ${group.users} memberships will be removed. Accounts, roles and invitations stay.`,
	);

	/** Reads the group first: the page may show an old number of members. */
	export async function ask(handle: string) {
		const result = await api('GET', `groups/${handle}`);
		if (!result.ok) {
			toast.error('The group was not deleted', {
				description: result.status === 404 ? 'It was already deleted.' : result.message,
			});
			return;
		}
		group = result.data;
		confirming = true;
	}

	async function remove({ handle, name, seen }: GroupView) {
		const result = await api('DELETE', `groups/${handle}`, { seen });
		if (result.ok) {
			toast.success(`${name} deleted`);
			ondeleted();
		} else if (result.status === 409) {
			toast.error('The group changed. Check it and confirm again.');
			await ask(handle);
		} else {
			toast.error('The group was not deleted', { description: result.message });
		}
	}
</script>

<AlertDialog
	bind:open={confirming}
	destructive
	title="Delete {group?.name}?"
	description={loss}
	confirm="Delete group"
	onconfirm={() => group && void remove(group)}
/>
