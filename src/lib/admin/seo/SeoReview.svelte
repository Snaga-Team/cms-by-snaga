<script lang="ts">
	import type { ReviewedForm } from './reviewed-form.svelte.ts';
	import { count, showAddress } from '../format.ts';
	import { joinNames } from '../access/roles.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Table from '../ui/Table.svelte';

	/** What the settings change on the site. They are saved only after the person has seen it. */
	type Reviewed = Pick<ReviewedForm, 'review' | 'newer' | 'saving' | 'save' | 'changed'>;
	interface Props {
		form: Reviewed;
		/** Saves with the review that the person has seen. */
		onapply?: (seen: string) => Promise<boolean>;
	}
	let { form, onapply = (seen) => form.save(seen) }: Props = $props();
	const { review } = $derived(form);
	let showsPages = $state(false);

	const changed = $derived.by(() => {
		const text = joinNames(form.changed);
		return text.charAt(0).toUpperCase() + text.slice(1);
	});
	const isSame = (before: object, after: object) =>
		JSON.stringify(before) === JSON.stringify(after);
	function close() {
		form.review = form.newer = undefined;
		showsPages = false;
	}
</script>

{#if review}
	<Dialog
		bind:open={() => true, (open) => !open && close()}
		title="Review SEO changes"
		description={review.total > 0
			? `${count(review.total, 'published page')} will change. Draft content stays unpublished.`
			: 'The change concerns the whole site.'}
		class="max-w-140"
	>
		{#if form.newer}
			<Alert title="Review out of date">
				<p>The site or its settings changed after the review.</p>
			</Alert>
		{:else if showsPages}
			<ul class="flex flex-col gap-6">
				{#each review.pages as { address, title, source, before, after, social, indexing } (address)}
					<li>
						<h3 class="font-medium">{source} · {title}</h3>
						<p class="font-mono text-xs text-muted-foreground">{showAddress(address)}</p>
						{#if isSame(before, after) && social.length + indexing.length > 0}
							{@render rows([...social, ...indexing])}
						{:else if isSame(before, after)}
							<p class="mt-2 text-muted-foreground">
								Its texts stay. The favicon or the verification changes.
							</p>
						{:else}
							<dl class="mt-2 grid gap-2">
								{#each [['Before', before], ['After', after]] as const as [label, texts] (label)}
									<div>
										<Caption as="dt" tracked>
											{label}
										</Caption>
										<dd class="mt-1 wrap-anywhere">
											{texts.title}
											{#if before.description !== after.description}
												<span class="block text-muted-foreground">
													{texts.description || 'No description'}
												</span>
											{/if}
										</dd>
									</div>
								{/each}
							</dl>
							{@render rows([...social, ...indexing])}
						{/if}
					</li>
				{/each}
			</ul>
			{#if review.total - review.hidden > review.pages.length}
				<p class="mt-4 text-muted-foreground">
					These are the first {review.pages.length} pages.
				</p>
			{/if}
		{:else}
			<h3 class="mb-4 font-medium">{changed}</h3>
			{#if review.notes.length > 0}
				<div class="mb-4">
					<Alert variant="warning">
						{#each review.notes as note (note)}<p>{note}</p>{/each}
					</Alert>
				</div>
			{/if}
			{#if review.groups.length > 0}
				<Table label="Changed pages" plain>
					{#snippet head()}
						<th>Content</th>
						<th>Pages</th>
					{/snippet}
					{#each review.groups as { title, pages } (title)}
						<tr>
							<td class="font-medium">{title}</td>
							<td>{pages}</td>
						</tr>
					{/each}
				</Table>
			{/if}
			{#if review.hidden > 0}
				<p class="mt-4 text-muted-foreground">
					{count(review.hidden, 'page')} that your role does not open also
					{review.hidden === 1 ? 'changes' : 'change'}.
				</p>
			{/if}
		{/if}
		{#snippet footer()}
			{#if form.newer}
				<Button variant="outline" onclick={close}>Cancel</Button>
				<Button
					onclick={() => {
						form.review = form.newer;
						form.newer = undefined;
						showsPages = false;
					}}
				>
					Refresh review
				</Button>
			{:else if showsPages}
				<Button variant="outline" onclick={close}>Cancel</Button>
				<Button onclick={() => (showsPages = false)}>Back to review</Button>
			{:else}
				{#if review.pages.length > 0}
					<Button variant="outline" onclick={() => (showsPages = true)}>Review pages</Button>
				{/if}
				<Button variant="outline" onclick={close}>Cancel</Button>
				<Button
					data-autofocus
					disabled={form.saving}
					onclick={async () => {
						if (await onapply(review.seen)) showsPages = false;
					}}
				>
					Apply changes
				</Button>
			{/if}
		{/snippet}
	</Dialog>
{/if}

{#snippet rows(list: { label: string; before: string; after: string }[])}
	{#if list.length > 0}
		<dl class="mt-2 grid gap-2">
			{#each list as { label, before, after } (label)}
				<div>
					<Caption as="dt" tracked>{label}</Caption>
					<dd class="mt-1 wrap-anywhere">
						<span class="block text-muted-foreground">
							<span class="sr-only">Before:</span>
							{before || 'Nothing'}
						</span>
						<span class="sr-only">After:</span>
						{after || 'Nothing'}
					</dd>
				</div>
			{/each}
		</dl>
	{/if}
{/snippet}
