<script lang="ts">
	import type { SubmissionsData } from '../../server/dashboard/dashboard-types.ts';
	import { count } from '../format.ts';
	import Caption, { captionClass } from '../ui/Caption.svelte';

	let { data }: { data: SubmissionsData } = $props();

	/** Forms with a color of their own. The rest share the last one. */
	const NAMED = 4;
	const colors = ['bg-chart-1', 'bg-chart-2', 'bg-chart-3', 'bg-chart-4', 'bg-muted-foreground'];
	const HEIGHT = 56;

	const named = $derived(data.forms.slice(0, NAMED));
	const others = $derived(data.forms.slice(NAMED));
	const sum = (counts: number[]) => counts.reduce((total, one) => total + one, 0);
	const days = $derived(
		data.days.map(({ day, counts }) => ({
			day,
			total: sum(counts),
			parts: [...counts.slice(0, NAMED), sum(counts.slice(NAMED))],
		})),
	);
	const highest = $derived(Math.max(1, ...days.map(({ total }) => total)));
	// The day is already one of the time zone of the project.
	const nameOf = (day: string, weekday: 'short' | 'long') =>
		new Date(day).toLocaleDateString('en', { weekday, timeZone: 'UTC' });

	const change = $derived.by(() => {
		if (data.previous === 0) return data.total > 0 ? 'none the week before' : '';
		const percent = Math.round((data.total / data.previous - 1) * 100);
		return `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent)}% vs previous week`;
	});
	const hrefOf = (handle: string) => `/admin/forms/${handle}/submissions?period=7`;
</script>

<p class="font-medium">{[count(data.total, 'submission'), change].filter(Boolean).join(' · ')}</p>
<ol class="mt-3 flex items-end gap-2" aria-label="Submissions by day">
	{#each days as { day, total, parts } (day)}
		<li class={['min-w-0 flex-1 text-center', captionClass({ verbatim: true })]}>
			<span class="sr-only">{nameOf(day, 'long')}: {total}</span>
			<div aria-hidden="true">
				<span>{total}</span>
				<div class="mt-1 flex flex-col-reverse border-b">
					{#each parts as part, index (index)}
						{#if part > 0}
							<div class={colors[index]} style:height="{(part / highest) * HEIGHT}px"></div>
						{/if}
					{/each}
				</div>
				<span class="mt-1 block uppercase">{nameOf(day, 'short')}</span>
			</div>
		</li>
	{/each}
</ol>
<ul class="mt-2" aria-label="By form">
	{#each named as { handle, title, total }, index (handle)}
		<li>
			<a href={hrefOf(handle)} class="flex h-7 items-center gap-2 font-medium hover:bg-secondary">
				<span class={['size-2 shrink-0', colors[index]]} aria-hidden="true"></span>
				<span class="min-w-0 flex-1 truncate">{title}</span>
				<Caption verbatim as="span">{total}</Caption>
			</a>
		</li>
	{/each}
	{#if others.length > 0}
		<li>
			<a href="/admin/forms" class="flex h-7 items-center gap-2 font-medium hover:bg-secondary">
				<span class={['size-2 shrink-0', colors[NAMED]]} aria-hidden="true"></span>
				<span class="min-w-0 flex-1 truncate">{count(others.length, 'other form')}</span>
				<Caption verbatim as="span">
					{sum(others.map(({ total }) => total))}
				</Caption>
			</a>
		</li>
	{/if}
</ul>
