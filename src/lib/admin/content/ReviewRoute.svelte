<script lang="ts">
	import type { RouteReview } from '../../server/content/content-types.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import RedirectOption from '../seo/RedirectOption.svelte';

	/** Live pages that get another address. */
	interface Props {
		open: boolean;
		review: RouteReview;
		onsave: (redirect: boolean) => void;
	}
	let { open = $bindable(), review, onsave }: Props = $props();
	const MOST = 50;
	const shown = $derived(review.moved.slice(0, MOST));
	const leaves = $derived(review.moved.some(({ to }) => to === undefined));
	const moves = $derived(review.moved.some(({ from, to }) => from && to));
	let redirect = $state(true);
</script>

<Dialog
	bind:open
	title="Review addresses"
	description={count(review.total, 'live entry', 'live entries')}
>
	<div class="flex flex-col gap-4">
		<ul class="max-h-64 overflow-y-auto border" aria-label="Addresses">
			{#each shown as { key, locale, title, from, to } (`${key}.${locale}`)}
				<li class="border-b px-3 py-2 last:border-b-0">
					<p class="truncate font-medium">{title}</p>
					<Caption verbatim class="wrap-anywhere">
						{from ? decodeURI(from) : 'No page'} → {to ? decodeURI(to) : 'No page'}
					</Caption>
				</li>
			{/each}
			{#if review.total > shown.length}
				<li class="px-3 py-2 text-muted-foreground">And {review.total - shown.length} more.</li>
			{/if}
		</ul>
		{#if leaves}
			<Alert variant="warning">Entries marked “No page” leave the site. Their content stays.</Alert>
		{/if}
		{#if moves}
			<RedirectOption
				id="route-redirect"
				bind:checked={redirect}
				label="Create 301 redirects to the new addresses"
				note="Links to entries on this site follow by themselves. Links from other sites need the redirects."
			/>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			onclick={() => {
				// Closing takes the review away from the parent.
				onsave(redirect);
				open = false;
			}}
		>
			Change addresses
		</Button>
	{/snippet}
</Dialog>
