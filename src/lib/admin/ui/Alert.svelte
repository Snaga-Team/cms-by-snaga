<script lang="ts">
	import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Info from '@lucide/svelte/icons/info';
	import type { Snippet } from 'svelte';

	let {
		variant = 'destructive',
		title,
		children,
	}: { variant?: keyof typeof colors; title?: string; children?: Snippet } = $props();
	const colors = {
		destructive: 'bg-destructive-subtle text-destructive-subtle-foreground',
		warning: 'bg-warning-subtle text-warning-subtle-foreground',
		success: 'bg-success-subtle text-success-subtle-foreground',
		info: 'bg-info-subtle text-info-subtle-foreground',
	};
	const Icon = $derived(
		variant === 'info' ? Info : variant === 'success' ? CircleCheck : CircleAlert,
	);
</script>

<div
	role={variant === 'destructive' ? 'alert' : 'status'}
	class={['flex gap-2 p-2.5', colors[variant]]}
>
	<Icon class="size-5 shrink-0" aria-hidden="true" />
	<div class="min-w-0">
		{#if title}<p class="font-medium">{title}</p>{/if}
		{@render children?.()}
	</div>
</div>
