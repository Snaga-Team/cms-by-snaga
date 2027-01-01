import { toast } from 'svelte-sonner';
import type { EntryAddress } from '../../api-routes.ts';
import type { ReviewView } from '../../server/content/review-types.ts';
import { api } from '../api.ts';
import type { SharedForm } from '../visual/shared-form.svelte.ts';

type Form = Pick<SharedForm, 'online' | 'newer' | 'saving' | 'dirty' | 'stored' | 'save'>;

/** The review of the draft in the form: whether it can be asked for, and by which request. */
export class ReviewRequest {
	readonly #form: Form;
	readonly #path: EntryAddress;
	readonly #locale: string;

	current = $state.raw<ReviewView>();
	/** The reviewer is being chosen. */
	choosing = $state(false);
	#refreshing = $state(false);

	constructor(form: Form, path: EntryAddress, locale: string, review: ReviewView | undefined) {
		this.#form = form;
		this.#path = path;
		this.#locale = locale;
		this.current = review;
	}

	/** The reviewer is still there, so a newer draft goes to the same person. */
	readonly #canRefresh = $derived(
		this.current?.status === 'pending' && this.current.reviewerCanDecide,
	);
	readonly canRequest = $derived.by(() => {
		const { online, newer, saving, dirty, stored } = this.#form;
		if (!online || newer || saving || this.#refreshing || !(dirty || stored.draft)) return false;
		const review = this.current;
		if (!review || dirty || review.version !== stored.seen.draft) return true;
		return review.status === 'changes' || !(review.status === 'approved' || this.#canRefresh);
	});
	readonly label = $derived(
		this.#canRefresh && this.canRequest ? 'Update request' : 'Request review',
	);

	/** Only a saved draft is reviewed. */
	request = async () => {
		if (this.#form.dirty && !(await this.#form.save())) return;
		if (this.#canRefresh) await this.refresh();
		else this.choosing = true;
	};

	/** Sends the saved draft to the same reviewer. The earlier decision ends. */
	refresh = async () => {
		if (!this.current || this.#refreshing) return;
		this.#refreshing = true;
		const result = await api('POST', `${this.#path}/refresh-review`, {
			locale: this.#locale,
			seen: this.#form.stored.seen,
			id: this.current.id,
		});
		this.#refreshing = false;
		if (result.ok) {
			const { review } = result.data;
			this.current = review;
			toast.success('Review updated', { description: `${review.reviewer} sees the new version.` });
			return;
		}
		const details = result.details as { error?: string; review?: ReviewView } | undefined;
		if (details?.error === 'review-changed') this.current = details.review;
		toast.error('The review was not updated', { description: result.message });
	};
}
