<script lang="ts">
	import type { GitView } from '../../server/git/git-types.ts';
	import { count, formatAgo } from '../format.ts';
	import Caption from '../ui/Caption.svelte';

	let { data }: { data: GitView } = $props();
	const SHOWN = 4;
	const looks = {
		added: { letter: 'A', label: 'Added', class: 'text-success-text' },
		modified: { letter: 'M', label: 'Changed', class: 'text-warning-text' },
		deleted: { letter: 'D', label: 'Deleted', class: 'text-danger-text' },
	};
</script>

{#if data.problem !== undefined}
	<p class="font-medium">Git is not ready</p>
	<p class="mt-1 text-muted-foreground">The section Git says what is missing.</p>
{:else}
	{const last = $derived(data.commits[0])}
	<p class="font-medium">
		{count(data.files.length, 'changed file')} · {count(data.ahead, 'unpushed commit')}
	</p>
	{#if data.files.length > 0}
		<ul class="mt-3 bg-secondary p-3 font-mono text-xs leading-5.5" aria-label="Changed files">
			{#each data.files.slice(0, SHOWN) as { path, state } (path)}
				<li class="flex gap-3">
					<span class={['font-medium', looks[state].class]} title={looks[state].label}>
						<span aria-hidden="true">{looks[state].letter}</span>
						<span class="sr-only">{looks[state].label}:</span>
					</span>
					<span class="truncate" title={path}>{path}</span>
				</li>
			{/each}
			{#if data.files.length > SHOWN}
				<li class="text-muted-foreground">and {data.files.length - SHOWN} more</li>
			{/if}
		</ul>
	{/if}
	{#if last}
		<Caption class="mt-3 truncate">
			Last commit {formatAgo(last.at)} · {last.by}
		</Caption>
	{/if}
{/if}
