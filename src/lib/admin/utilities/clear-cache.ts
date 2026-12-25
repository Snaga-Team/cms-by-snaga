import { toast } from 'svelte-sonner';
import { api } from '../api.ts';

/** Both caches of the section Utilities. Says how it went. */
export async function clearCache(): Promise<void> {
	for (const cache of ['pictures', 'files']) {
		const result = await api('POST', 'utilities/cache', { cache });
		if (!result.ok) {
			toast.error('The cache was not cleared', { description: result.message });
			return;
		}
	}
	toast.success('Cache cleared');
}
