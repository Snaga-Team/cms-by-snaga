<script lang="ts">
	import {
		Check,
		Clock,
		CloudCheck,
		Lock,
		RefreshCw,
		TriangleAlert,
		Type,
		type LucideIcon,
	} from '@lucide/svelte';

	/** Where the edits are now. */
	let { status }: { status: string } = $props();

	const looks: Record<string, [LucideIcon, string]> = {
		Editing: [Type, 'text-info-text'],
		'Saving draft': [Clock, 'text-info-text'],
		'Saving…': [Clock, 'text-info-text'],
		'Unsaved changes': [Type, 'text-info-text'],
		Connecting: [RefreshCw, 'text-muted-foreground'],
		Reconnecting: [RefreshCw, 'text-info-text'],
		'Changes synced': [CloudCheck, 'text-success-text'],
		'Stored locally': [Lock, 'text-warning-text'],
		Offline: [Lock, 'text-warning-text'],
		'Saving paused': [TriangleAlert, 'text-warning-text'],
		'Not saved': [TriangleAlert, 'text-danger-text'],
		'Save failed': [TriangleAlert, 'text-danger-text'],
		Deleted: [TriangleAlert, 'text-danger-text'],
		'Read only': [Lock, 'text-muted-foreground'],
	};
	const [Icon, color] = $derived(looks[status] ?? [Check, 'text-success-text']);
</script>

<p class={['ml-auto flex min-w-0 items-center gap-2', color]} role="status">
	{#if status}
		<Icon class="size-4 shrink-0" aria-hidden="true" />
		<span class="truncate max-sm:sr-only">{status}</span>
	{/if}
</p>
