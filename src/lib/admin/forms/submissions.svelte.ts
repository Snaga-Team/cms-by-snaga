import { toast } from 'svelte-sonner';
import type { DeliveryState, PreparedExport } from '../../server/forms/submissions-types.ts';
import { api } from '../api.ts';
import { count } from '../format.ts';

/** The submission that was open last. Its row gets the focus when the list is back. */
export const opened = { id: '' };

export const deliveryNames: Record<DeliveryState, string> = {
	none: 'No email',
	waiting: 'Sending',
	sent: 'Sent',
	failed: 'Failed',
};

type ExportBody =
	{ ids: string[] } | { filters: { search: string; status?: string; period: string } };

/** A CSV file: first the server fixes what is in it, then it gives the whole file or nothing. */
export class CsvExport {
	/** How many submissions are on the way. Undefined: nothing is going on. */
	working = $state<number>();
	failure = $state('');
	#last: { handle: string; body: ExportBody; total: number } | undefined;
	#stop: AbortController | undefined;

	async start(handle: string, body: ExportBody, total: number) {
		this.cancel();
		this.#last = { handle, body, total };
		const stop = (this.#stop = new AbortController());
		this.working = total;
		const path = `forms/${handle}/submissions/export` as const;
		const prepared = await api('POST', path, body);
		if (stop.signal.aborted) return;
		if (!prepared.ok) return this.#fail(prepared.message);
		this.working = prepared.data.total;
		try {
			const response = await fetch(`/admin/api/${path}/${prepared.data.key}`, {
				signal: stop.signal,
			});
			if (!response.ok) {
				const problem = await response.json().catch(() => undefined);
				if (stop.signal.aborted) return;
				return this.#fail(problem?.message ?? 'Something went wrong. Try again.');
			}
			// Waits for the last byte: a connection that breaks leaves no file.
			const file = await response.blob();
			if (stop.signal.aborted) return;
			save(file, `${handle}-submissions.csv`);
			this.working = undefined;
			toast.success(`${count(prepared.data.total, 'submission')} exported`);
		} catch {
			if (stop.signal.aborted) return;
			this.#fail('The server did not answer. Check your connection and try again.');
		}
	}
	retry() {
		if (this.#last) void this.start(this.#last.handle, this.#last.body, this.#last.total);
	}
	cancel() {
		this.#stop?.abort();
		this.working = undefined;
		this.failure = '';
	}
	#fail(message: string) {
		this.working = undefined;
		this.failure = message;
	}
}

function save(file: Blob, name: string) {
	const url = URL.createObjectURL(file);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Change = 'spam' | 'restore' | 'delete';
const words = { spam: 'marked as spam', restore: 'restored to the inbox', delete: 'deleted' };

/** Says what happened. `onchanged` is also called after Undo. */
export async function changeSubmissions(
	handle: string,
	action: Change,
	ids: string[],
	onchanged: () => void,
): Promise<boolean> {
	const path = `forms/${handle}/submissions/change` as const;
	const result = await api('POST', path, { action, ids });
	if (!result.ok) {
		toast.error('Nothing was changed', { description: result.message });
		return false;
	}
	toast.success(`${count(result.data.changed, 'submission')} ${words[action]}`, {
		...(action === 'spam' && {
			action: {
				label: 'Undo',
				onClick: () => void changeSubmissions(handle, 'restore', ids, onchanged),
			},
		}),
	});
	onchanged();
	return true;
}
