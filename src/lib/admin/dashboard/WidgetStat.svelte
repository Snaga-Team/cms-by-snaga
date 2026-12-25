<script lang="ts">
	import type { StatData } from '../../server/dashboard/dashboard-types.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import CountLinks from './CountLinks.svelte';

	interface Props {
		title: string;
		data: StatData;
		/** The dialog with where the number comes from. */
		open: boolean;
	}
	let { title, data, open = $bindable() }: Props = $props();

	const texts = { danger: 'text-danger-text', warning: 'text-warning-text' };
	const marks = { danger: 'bg-danger-text', warning: 'bg-warning-text' };
	const groups = $derived(data.groups.filter(({ rows }) => rows.length > 0));
	const number = $derived(data.total.toLocaleString('en').replaceAll(',', '\u00a0'));
</script>

<div>
	<p
		class={[
			'font-display text-5xl font-semibold tracking-[-0.02em]',
			data.isProblem && data.tone && texts[data.tone],
		]}
	>
		{number}
	</p>
	<p
		class={[
			'mt-3 flex items-center gap-2 font-mono text-xs tracking-wide uppercase',
			data.tone ? texts[data.tone] : 'text-muted-foreground',
		]}
	>
		{#if data.tone}<span class={['size-2', marks[data.tone]]} aria-hidden="true"></span>{/if}
		{data.note}
	</p>
</div>

<Dialog bind:open {title} description="Choose a line to open exactly these items.">
	{#each groups as group (group.label)}
		<section class="not-first:mt-5">
			<Caption as="h3" tracked class="mb-1">
				{group.label}
			</Caption>
			<CountLinks rows={group.rows} label={group.label} />
		</section>
	{/each}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
	{/snippet}
</Dialog>
