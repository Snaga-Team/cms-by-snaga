<script lang="ts">
	import type { GitFile } from '../../server/git/git-types.ts';
	import type { DiffLine } from '../../server/git/git-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';

	let { path, open = $bindable() }: { path: string; open: boolean } = $props();

	let result = $state.raw<ApiResult<GitFile>>();
	async function load() {
		result = undefined;
		result = await api('GET', `git/file?path=${encodeURIComponent(path)}`);
	}
	void load();

	const looks: Record<DiffLine['kind'], { sign: string; say: string; class: string }> = {
		place: { sign: ' ', say: '', class: 'bg-secondary text-muted-foreground' },
		same: { sign: ' ', say: '', class: '' },
		added: {
			sign: '+',
			say: 'Added:',
			class: 'bg-success-subtle text-success-subtle-foreground',
		},
		removed: {
			sign: '−',
			say: 'Removed:',
			class: 'bg-destructive-subtle text-destructive-subtle-foreground',
		},
	};
</script>

<Dialog bind:open title={path} description="Compared with the last commit." class="max-w-240">
	{#if !result}
		<Skeleton class="h-40 w-full" />
	{:else if !result.ok}
		<Alert title="Unable to load the changes">
			{result.status === 404 ? 'This file has no changes any more.' : result.message}
		</Alert>
	{:else if !result.data.lines}
		<p class="text-muted-foreground">This is not a text file, so its contents cannot be shown.</p>
	{:else if result.data.lines.length === 0}
		<p class="text-muted-foreground">The file is empty.</p>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="overflow-x-auto border" tabindex="0" role="region" aria-label="Changed lines">
			<div class="w-max min-w-full py-1 font-mono text-xs">
				{#each result.data.lines as line, index (index)}
					<p class={['px-3 py-0.5 whitespace-pre', looks[line.kind].class]}>
						<span aria-hidden="true">{`${looks[line.kind].sign} `}</span><span class="sr-only">
							{looks[line.kind].say}
						</span>{line.text}
					</p>
				{/each}
			</div>
		</div>
		{#if result.data.cut}
			<p class="mt-2 text-muted-foreground">Only the first {result.data.lines.length} lines.</p>
		{/if}
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Close</Button>
	{/snippet}
</Dialog>
