<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { api } from '../api.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import RoleUsers from './RoleUsers.svelte';

	interface Props {
		/** `users` is undefined when the person may not see them. The server checks anyway. */
		role: { handle: string; title: string; users: number | undefined };
		ondeleted: () => void;
	}
	let { role, ondeleted }: Props = $props();

	let confirming = $state(false);
	let inUse = $state(false);

	export function ask() {
		if (role.users) inUse = true;
		else confirming = true;
	}

	async function remove() {
		// Read just before: the list does not know the version of the file.
		const found = await api('GET', `roles/${role.handle}`);
		const result = found.ok
			? await api('DELETE', `roles/${role.handle}`, { seen: found.data.seen })
			: found;
		if (result.ok) {
			toast.success(`${role.title} deleted`);
			ondeleted();
		} else if ((result.details as { error?: string } | undefined)?.error === 'in-use') {
			inUse = true;
		} else {
			toast.error('The role was not deleted', { description: result.message });
		}
	}
</script>

<AlertDialog
	bind:open={confirming}
	destructive
	title="Delete {role.title}?"
	description="{role.users === 0
		? 'This role has no users. '
		: ''}Its permissions will be permanently removed."
	confirm="Delete role"
	onconfirm={remove}
/>
<RoleUsers bind:open={inUse} {role} blocking />
