<script lang="ts">
	import { count } from '../format.ts';
	import type { CsvExport } from './submissions.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';

	let { csv }: { csv: CsvExport } = $props();
</script>

{#if csv.working !== undefined}
	<Card padding={3} class="mb-4 flex flex-wrap items-center justify-between gap-4">
		<div role="status">
			<p class="font-medium">Preparing {count(csv.working, 'submission')}</p>
			<p class="text-muted-foreground">Checking your export permission.</p>
		</div>
		<Button variant="ghost" onclick={() => csv.cancel()}>Cancel</Button>
	</Card>
{:else if csv.failure}
	<div class="mb-4">
		<Alert title="The file was not exported">
			<p>{csv.failure}</p>
			<div class="mt-2 flex gap-2">
				<Button variant="outline" size="sm" onclick={() => csv.retry()}>Try again</Button>
				<Button variant="ghost" size="sm" onclick={() => csv.cancel()}>Close</Button>
			</div>
		</Alert>
	</div>
{/if}
