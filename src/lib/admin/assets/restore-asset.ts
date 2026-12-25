import { goto } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { api } from '../api.ts';
import { changes } from '../changes.svelte.ts';

/** Restores a deleted file and tells how it went. Outlives the screen it was called from. */
export async function restoreAsset({ id, name }: { id: string; name: string }): Promise<void> {
	const result = await api('POST', `assets/deleted/${id}/restore`, {});
	changes.assets++;
	if (result.ok) {
		const renamed = result.data.name !== name;
		toast.success(`${name} restored`, {
			description: renamed ? `The name was taken, so it is ${result.data.name} now.` : undefined,
		});
		return;
	}
	toast.error('The file was not restored', {
		description: result.message,
		action: { label: 'Open Deleted', onClick: () => void goto('/admin/assets?view=deleted') },
	});
}
