<script lang="ts">
	import type { RobotsView } from '../../server/seo/seo-types.ts';
	import Alert from '../ui/Alert.svelte';
	import CodeBlock from '../ui/CodeBlock.svelte';

	/** The whole `robots.txt`, with what is worth a look in it. */
	let { file }: { file: RobotsView } = $props();
</script>

<div class="flex flex-col gap-4">
	<CodeBlock name="robots.txt" text={file.text} />
	{#if file.conflicts.length > 0}
		<Alert variant="warning" title="Check these rules">
			<ul class="list-disc pl-4">
				{#each file.conflicts as conflict (conflict)}<li>{conflict}</li>{/each}
			</ul>
		</Alert>
	{/if}
</div>
