<script lang="ts">
	import Copy from '@lucide/svelte/icons/copy';
	import { toast } from 'svelte-sonner';
	import Button from '../ui/Button.svelte';

	/** Paths of values in an entry: `billing.city`. */
	let { paths }: { paths: string[] } = $props();
	async function copy() {
		try {
			await navigator.clipboard.writeText(paths.join('\n'));
			toast.success('Paths copied');
		} catch {
			toast.error('The browser did not allow copying');
		}
	}
</script>

<section aria-label="Field paths" class="border">
	<div class="flex min-h-9 items-center justify-between border-b py-1 pr-1 pl-3">
		<h3 class="font-medium">Field paths</h3>
		<Button variant="ghost" size="icon-sm" aria-label="Copy field paths" onclick={copy}>
			<Copy aria-hidden="true" />
		</Button>
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<ol tabindex="0" class="max-h-48 overflow-auto bg-secondary p-3 font-mono text-xs">
		{#each paths as path, index (index)}
			<li class="flex gap-4">
				<span class="w-5 shrink-0 text-right text-muted-foreground" aria-hidden="true">
					{index + 1}
				</span>
				{path}
			</li>
		{:else}
			<li class="text-muted-foreground">No fields yet</li>
		{/each}
	</ol>
</section>
