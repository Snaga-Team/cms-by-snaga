<script lang="ts">
	import type { SitesReview } from '../../server/settings/site-changes.ts';
	import { count } from '../format.ts';
	import { siteName } from '../access/roles.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import RedirectOption from '../seo/RedirectOption.svelte';

	/** Pages that get another address and languages that leave the site. */
	interface Props {
		review: SitesReview;
		onclose: () => void;
		onsave: (answer: { seen: string; redirect: boolean }) => void;
	}
	let { review, onclose, onsave }: Props = $props();
	const { moved, movedTotal, deleted } = $derived(review);
	let redirect = $state(true);
</script>

<Dialog
	bind:open={() => true, (open) => !open && onclose()}
	title="Review changes to sites"
	description={movedTotal > 0
		? `${count(movedTotal, 'live page')} ${movedTotal === 1 ? 'gets' : 'get'} another address`
		: 'Look at what changes on the site.'}
>
	<div class="flex flex-col gap-4">
		{#if moved.length > 0}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex: a list that scrolls has to scroll from the keyboard -->
			<div class="max-h-64 overflow-y-auto border" role="group" aria-label="Addresses" tabindex="0">
				<ul>
					{#each moved as { title, from, to } (from)}
						<li class="border-b px-3 py-2 last:border-b-0">
							<p class="truncate font-medium">{title}</p>
							<Caption verbatim class="wrap-anywhere">
								{decodeURI(from)} → {decodeURI(to)}
							</Caption>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if movedTotal > moved.length}
			<p class="text-muted-foreground">
				{count(movedTotal - moved.length, 'more page')}
				{movedTotal - moved.length === 1 ? 'is' : 'are'} not in this list.
			</p>
		{/if}
		{#each deleted as { locale, pages } (locale)}
			<Alert variant="warning" title="{siteName(locale)} leaves the site">
				{pages === 0 ? 'It has no live pages.' : `${count(pages, 'live page')} will not open.`}
				Translations are kept for 30 days. Add the language again to bring them back.
			</Alert>
		{/each}
		{#if movedTotal > 0}
			<RedirectOption
				id="sites-redirect"
				bind:checked={redirect}
				label="Create 301 redirects to the new addresses"
				note="Links from other sites and from search keep working."
			/>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={onclose}>Cancel</Button>
		<Button
			variant={deleted.length > 0 ? 'destructive' : 'primary'}
			onclick={() => {
				const { seen } = review;
				onclose();
				onsave({ seen, redirect });
			}}
		>
			Save changes
		</Button>
	{/snippet}
</Dialog>
