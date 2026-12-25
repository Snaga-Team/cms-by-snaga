<script lang="ts">
	import type { LogRow } from '../../server/log-types.ts';
	import type { LogPage } from '../../server/utilities/utilities-types.ts';
	import { api } from '../api.ts';
	import { formatMoment } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import CodeBlock from '../ui/CodeBlock.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	let { timeZone }: { timeZone: string } = $props();

	let level = $state<string>('warning');
	let from = $state('');
	let to = $state('');
	let rows = $state.raw<LogRow[]>();
	let more = $state(false);
	let busy = $state(false);
	let message = $state('');
	/** Of the last question: an answer to an earlier one is of no use. */
	let asked = 0;

	const levels = [
		{ value: 'error', label: 'Errors' },
		{ value: 'warning', label: 'Warnings and errors' },
		{ value: 'info', label: 'Everything' },
	];
	const isWrong = $derived(from !== '' && to !== '' && from > to);
	const text = $derived(
		(rows ?? [])
			.map(({ time, level, area, message, count }) =>
				[
					formatMoment(time),
					level.toUpperCase().padEnd(7),
					area,
					message + (count > 1 ? ` (${count} times)` : ''),
				].join('  '),
			)
			.join('\n'),
	);

	async function load(before?: number) {
		const query = new URLSearchParams({ level });
		if (from) query.set('from', from);
		if (to) query.set('to', to);
		if (before) query.set('before', String(before));
		const question = ++asked;
		busy = true;
		const result = await api('GET', `utilities/logs?${query}`);
		if (question !== asked) return;
		busy = false;
		message = result.ok ? '' : result.message;
		if (!result.ok) return;
		rows = before ? [...(rows ?? []), ...result.data.rows] : result.data.rows;
		more = result.data.more;
	}
	/** Another filter starts anew. */
	function restart() {
		asked++;
		busy = false;
		if (!isWrong) void load();
	}
	void load();
</script>

<Card as="section" aria-labelledby="log-title">
	<div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
		<h2 id="log-title" class="text-base font-semibold">Application logs</h2>
		<p class="text-muted-foreground">Time zone: {timeZone}</p>
	</div>
	<div class="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] items-start gap-4">
		<Field id="log-level" label="Level">
			{#snippet children(control)}
				<Select
					{...control}
					class="w-full"
					bind:value={level}
					options={levels}
					onchange={restart}
				/>
			{/snippet}
		</Field>
		<Field id="log-from" label="From" error={isWrong ? 'From must not be later than To' : ''}>
			{#snippet children(control)}
				<Input {...control} type="date" bind:value={from} onchange={restart} />
			{/snippet}
		</Field>
		<Field id="log-to" label="To">
			{#snippet children(control)}
				<Input {...control} type="date" bind:value={to} onchange={restart} />
			{/snippet}
		</Field>
	</div>
	<div class="mt-4" aria-busy={busy}>
		{#if message}
			<TableState title="The log could not be loaded" {message} onretry={() => load()} />
		{:else if !rows}
			<Skeleton class="h-24 w-full" />
		{:else if rows.length === 0}
			<p class="border bg-secondary p-3 text-muted-foreground" role="status">
				Nothing was logged with these filters.
			</p>
		{:else}
			<CodeBlock name="Log" {text} />
		{/if}
	</div>
	{#if more && !message && !isWrong}
		<div class="mt-4 flex justify-center">
			<Button variant="ghost" disabled={busy} onclick={() => load(rows?.at(-1)?.id)}>
				Load more
			</Button>
		</div>
	{/if}
</Card>
