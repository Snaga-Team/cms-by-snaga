import { goto } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { api } from './api.ts';
import { changes } from './changes.svelte.ts';

const isKey = (path: string): path is keyof typeof changes => Object.hasOwn(changes, path);

/**
 * Restores a deleted taxonomy, term, global set, menu, template, shared section or form and tells how it went. `path` is
 * the one of the list, `taxonomies/<handle>` for a term. Outlives the screen it was called from.
 */
export async function restoreThing(
	path: string,
	{ name, title }: { name: string; title: string },
	description?: string,
): Promise<void> {
	const result = await api('POST', `${path}/deleted/${name}/restore`, {});
	changes[isKey(path) ? path : 'taxonomies']++;
	if (result.ok) {
		toast.success(`${title} restored`, { description });
		return;
	}
	toast.error(`${title} was not restored`, {
		description: result.message,
		action: { label: 'Open Deleted', onClick: () => void goto(`/admin/${path}?view=deleted`) },
	});
}
