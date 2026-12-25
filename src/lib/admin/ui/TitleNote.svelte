<script lang="ts">
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';

	/** Advice about a title that search engines may cut. It never stops anyone. */
	let { title, onmobile }: { title: string; onmobile: () => void } = $props();
	const MOST = 60;
	const length = $derived([...title].length);
</script>

{#if length > MOST}
	<div class="flex flex-col gap-2">
		<Alert variant="warning" title="Title may be truncated">
			<p>{length} characters. Review the mobile preview.</p>
		</Alert>
		<Button variant="outline" size="sm" class="self-start" onclick={onmobile}>
			Preview mobile
		</Button>
	</div>
{/if}
