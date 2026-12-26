<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';

	/** What cannot be changed here. */
	let { label, value }: { label: string; value: string } = $props();
</script>

<div class="flex min-h-6 items-center justify-between gap-4">
	<span class="flex min-w-0 items-center gap-2">
		<Lock class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
		<span class="truncate">{label}</span>
	</span>
	<span class="text-xs text-muted-foreground">{value}</span>
</div>
