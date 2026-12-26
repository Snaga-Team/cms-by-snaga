<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { Component } from 'svelte';
	import type { AffectedThing } from '../../server/blueprints/schema-changes-types.ts';

	/** One change, and where it needs work. */
	interface Props {
		icon: Component;
		label: string;
		value: string;
		affected: AffectedThing[];
		/** How many of them there are, also those that are not listed. */
		total: number;
	}
	let { icon: Icon, label, value, affected, total }: Props = $props();
	const id = $props.id();
	let open = $state(false);
	const Chevron = $derived(open ? ChevronDown : ChevronRight);
</script>

{#snippet content()}
	<Icon class="size-4 shrink-0" aria-hidden="true" />
	<span class="min-w-0 flex-1 wrap-anywhere">{label}</span>
	<span class="shrink-0 text-xs text-muted-foreground">{value}</span>
{/snippet}

{#if affected.length === 0}
	<div class="flex min-h-8 items-center gap-2">{@render content()}</div>
{:else}
	<button
		type="button"
		aria-expanded={open}
		aria-controls={id}
		onclick={() => (open = !open)}
		class="flex min-h-8 w-full cursor-pointer items-center gap-2 text-left hover:bg-muted"
	>
		{@render content()}
		<Chevron class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	</button>
	<div {id} hidden={!open} class="mt-1 max-h-48 overflow-y-auto border p-3">
		<ul class="flex flex-col gap-1">
			{#each affected as { title, path } (path)}
				<li>
					<!-- The edits here are not saved yet. -->
					<a href={path} target="_blank" class="underline underline-offset-4">{title}</a>
				</li>
			{/each}
		</ul>
		{#if total > affected.length}
			<p class="mt-2 text-muted-foreground">And {total - affected.length} more.</p>
		{/if}
	</div>
{/if}
