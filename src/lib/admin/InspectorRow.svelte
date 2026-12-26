<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { Component } from 'svelte';

	/** A way to another place, with what is there. */
	interface Props {
		label: string;
		value?: string | undefined;
		icon?: Component;
		id?: string;
		onclick: () => void;
	}
	let { label, value, icon: Icon, id, onclick }: Props = $props();
</script>

<button
	type="button"
	{id}
	{onclick}
	class="flex min-h-10 w-full cursor-pointer items-center gap-2 border px-3 text-left hover:bg-muted"
>
	{#if Icon}<Icon class="size-4 shrink-0" aria-hidden="true" />{/if}
	<span class="min-w-0 flex-1 truncate">{label}</span>
	{#if value}<span class="text-xs text-muted-foreground">{value}</span>{/if}
	<ChevronRight class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
</button>
