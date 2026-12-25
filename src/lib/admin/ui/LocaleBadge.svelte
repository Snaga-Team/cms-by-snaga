<script lang="ts">
	import { statuses, type Status } from './StatusBadge.svelte';

	/** Without a status the translation does not exist. Outdated: its origin changed later. */
	let {
		locale,
		status,
		outdated = false,
		meaning = status ? statuses[status].label : 'Missing',
	}: {
		locale: string;
		status: Status | undefined;
		outdated?: boolean;
		meaning?: string;
	} = $props();
	const text = $derived(outdated ? `${meaning}, outdated` : meaning);

	const mark = $derived.by(() => {
		if (!status) return 'border border-danger-text';
		return outdated ? 'bg-warning' : 'bg-muted-foreground';
	});
</script>

<span
	title={text}
	class={[
		'inline-flex h-5.5 items-center gap-1.5 border px-1.5 font-mono text-xs uppercase',
		status ? 'font-medium' : 'border-dashed text-muted-foreground',
		outdated ? 'bg-warning-subtle text-warning-subtle-foreground' : status && 'bg-background',
	]}
>
	<span class={['size-1.5', mark]} aria-hidden="true"></span>
	{locale}
	<span class="sr-only">{text}</span>
</span>
