<script lang="ts">
	import type { WpImportView, WpReason } from '../../server/import/wordpress/wordpress-types.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Caption from '../ui/Caption.svelte';
	import RowLink from '../ui/RowLink.svelte';
	import Table from '../ui/Table.svelte';

	/** `link`: address of the result, without the tab. */
	interface Props {
		review: NonNullable<WpImportView['review']>;
		link: string;
		/** The person can go on to the import. Undefined while that is not known. */
		mayChoose: boolean | undefined;
	}
	let { review, link, mayChoose }: Props = $props();

	const counts = $derived(review.counts);
	const ready = $derived(counts.whole + counts.noted);
	const noted = $derived(review.reasons.filter(({ result }) => result === 'noted'));
	const left = $derived(review.reasons.filter(({ result }) => result === 'left'));
	const entries = (amount: number) => count(amount, 'entry', 'entries');
	const to = (filter: Record<string, string>) => `${link}/entries?${new URLSearchParams(filter)}`;
	const leftBehind = $derived(left.length + review.leftOut.length);
</script>

{#snippet reasonRow({ id, message, fix, entries, types }: WpReason)}
	<tr class="relative hover:bg-secondary">
		<td class="w-1/3 min-w-48 py-2 break-words !whitespace-normal">
			<RowLink href={to({ reason: id })}>{message}</RowLink>
			<Caption as="p" verbatim>{types.join(', ')}</Caption>
		</td>
		<td>{entries}</td>
		<td class="min-w-48 py-2 !whitespace-normal text-muted-foreground">{fix}</td>
	</tr>
{/snippet}

<div class="flex flex-col gap-4">
	<Alert
		variant={ready > 0 ? 'success' : 'warning'}
		title={ready > 0
			? `${entries(ready)} can be moved${counts.noted > 0 ? `, ${counts.noted} with notes` : ''}`
			: 'No entry can be moved'}
	>
		<p>
			Nothing was written to the site.
			{#if ready > 0 && mayChoose}Choose what to move and where to.{/if}
			{#if ready > 0 && mayChoose === false}
				Only the person who uploaded the export can move its entries.
			{/if}
		</p>
	</Alert>
	{#each review.warnings as { title, text } (title)}
		<Alert variant="warning" {title}><p>{text}</p></Alert>
	{/each}
	{#if review.builders.length > 0}
		<Alert variant="info" title="Made with a page builder">
			<p>
				{review.builders
					.map(({ name, entries: built }) => `${name}: ${entries(built)}`)
					.join(', ')}. The layout of these pages does not move. Build the look by hand, or with an
				AI agent, which we recommend.
			</p>
		</Alert>
	{/if}
</div>

<div class="mt-8 flex flex-wrap items-start gap-8">
	<div class="flex min-w-0 flex-[3_1_36rem] flex-col gap-8">
		{#if review.types.length > 0}
			<section aria-labelledby="wordpress-types">
				<h2 id="wordpress-types" class="mb-3 font-medium">Entries</h2>
				<Table label="Entries by type">
					{#snippet head()}
						<th>Type</th>
						<th>Without notes</th>
						<th>With notes</th>
						<th>Stay behind</th>
					{/snippet}
					{#each review.types as type (type.name)}
						<tr class="relative hover:bg-secondary">
							<td class="w-1/2 min-w-48 py-2 break-words !whitespace-normal">
								<RowLink href={to({ type: type.name })}>{type.title}</RowLink>
								{#if type.fields.length > 0}
									<Caption as="p" verbatim>Fields: {type.fields.join(', ')}</Caption>
								{/if}
							</td>
							<td>{type.whole}</td>
							<td>{type.noted}</td>
							<td>{type.left}</td>
						</tr>
					{/each}
					{#snippet footer()}
						<Caption>{entries(ready + counts.left)}</Caption>
					{/snippet}
				</Table>
			</section>
		{/if}
		{#if noted.length > 0}
			<section aria-labelledby="wordpress-noted">
				<h2 id="wordpress-noted" class="font-medium">Moves with notes</h2>
				<p class="mt-1 mb-3 text-muted-foreground">
					A part of these entries is lost or needs a hand. Open a note to see them.
				</p>
				<Table label="Moves with notes">
					{#snippet head()}
						<th>Note</th>
						<th>Entries</th>
						<th>What to know</th>
					{/snippet}
					{#each noted as reason (reason.id)}{@render reasonRow(reason)}{/each}
					{#snippet footer()}
						<Caption>{count(noted.length, 'note')} · {entries(counts.noted)}</Caption>
					{/snippet}
				</Table>
			</section>
		{/if}
		{#if leftBehind > 0}
			<section aria-labelledby="wordpress-left">
				<h2 id="wordpress-left" class="font-medium">Won’t be moved</h2>
				<p class="mt-1 mb-3 text-muted-foreground">This content stays in your WordPress export.</p>
				<Table label="Won’t be moved">
					{#snippet head()}
						<th>Content</th>
						<th>Count</th>
						<th>Reason</th>
					{/snippet}
					{#each left as reason (reason.id)}{@render reasonRow(reason)}{/each}
					{#each review.leftOut as { title, count, reason } (title)}
						<tr>
							<td class="w-1/3 min-w-48 py-2 break-words !whitespace-normal">{title}</td>
							<td>{count}</td>
							<td class="min-w-48 py-2 !whitespace-normal text-muted-foreground">{reason}</td>
						</tr>
					{/each}
					{#snippet footer()}
						<Caption>{count(leftBehind, 'reason')}</Caption>
					{/snippet}
				</Table>
			</section>
		{/if}
	</div>
	<section aria-labelledby="wordpress-found" class="min-w-0 flex-[1_1_16rem]">
		<h2 id="wordpress-found" class="font-medium">Found in the file</h2>
		<p class="mt-1 mb-3 text-muted-foreground">
			Compare with WordPress. A plugin can hide a type from the export, and then the number is
			lower.
		</p>
		<Table label="Found in the file">
			{#snippet head()}
				<th>Content</th>
				<th>Count</th>
			{/snippet}
			{#each review.found as { title, count } (title)}
				<tr>
					<td class="w-full break-words !whitespace-normal">{title}</td>
					<td>{count}</td>
				</tr>
			{/each}
			{#snippet footer()}
				<Caption verbatim class="break-all">{review.site.address}</Caption>
			{/snippet}
		</Table>
	</section>
</div>
