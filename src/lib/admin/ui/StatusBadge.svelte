<script lang="ts" module>
	export const statuses = {
		published: { label: 'Published', color: 'bg-success' },
		draft: { label: 'Draft', color: 'bg-muted-foreground' },
		'unpublished-changes': { label: 'Unpublished changes', color: 'bg-warning' },
	};
	export type Status = keyof typeof statuses;
</script>

<script lang="ts">
	import Badge from './Badge.svelte';

	/** `inReview` hides the status: it is what someone has to act on. */
	let {
		status,
		inReview = false,
		broken = false,
	}: { status: Status; inReview?: boolean; broken?: boolean } = $props();
	const shown = $derived(
		broken
			? { label: 'Unreadable file', color: 'bg-destructive' }
			: inReview
				? { label: 'In review', color: 'bg-warning' }
				: statuses[status],
	);
</script>

<Badge>
	<span class={['size-1.5', shown.color]} aria-hidden="true"></span>
	{shown.label}
</Badge>
