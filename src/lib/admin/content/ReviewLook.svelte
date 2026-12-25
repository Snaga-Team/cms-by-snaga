<script lang="ts">
	import type { LookReview } from '../../server/content/content-types.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import PagesByLocale from '../ui/PagesByLocale.svelte';

	/** Live pages that get another template. */
	interface Props {
		open: boolean;
		review: LookReview;
		/** Undefined: the markup of the site. */
		template: string | undefined;
		onsave: () => void;
	}
	let { open = $bindable(), review, template, onsave }: Props = $props();
	const hidden = $derived(review.total - review.pages.length);
</script>

<Dialog
	bind:open
	title={template ? `Use ${template}?` : 'Use no template?'}
	description="{count(review.total, 'live page')} {review.total === 1
		? 'changes'
		: 'change'} at once."
>
	<div class="flex flex-col gap-4">
		{#if review.pages.length > 0}<PagesByLocale pages={review.pages} />{/if}
		{#if hidden > 0}
			<p class="text-muted-foreground">
				{count(hidden, 'page')} of them {hidden === 1 ? 'is' : 'are'} closed to you.
			</p>
		{/if}
		<Alert variant="warning">
			Content and drafts of the entries stay as they are. Layouts that the entries have chosen show
			Default when the template does not have them.
		</Alert>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			onclick={() => {
				// Closing takes the review away from the parent.
				onsave();
				open = false;
			}}
		>
			Change template
		</Button>
	{/snippet}
</Dialog>
