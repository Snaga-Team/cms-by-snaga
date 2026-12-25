<script lang="ts">
	import { Tabs } from 'bits-ui';
	import type { Snippet } from 'svelte';

	interface Props {
		label: string;
		value: string;
		tabs: readonly { value: string; label: string }[];
		onchange: (value: string) => void;
		/** Shows more in a tab than its label. */
		tab?: Snippet<[{ value: string; label: string }]>;
		/** Stands after the tabs. */
		end?: Snippet;
		/** Something is dragged over the tab. */
		onhover?: (value: string) => void;
		/** The active panel. */
		children: Snippet;
	}

	let { label, value, tabs, onchange, tab: content, end, onhover, children }: Props = $props();
</script>

<Tabs.Root bind:value={() => value, onchange}>
	<div class="mb-5 flex flex-wrap items-center gap-x-2 gap-y-3">
		<Tabs.List aria-label={label} class="flex min-w-0 gap-1 overflow-x-auto">
			{#each tabs as tab (tab.value)}
				<Tabs.Trigger
					value={tab.value}
					ondragenter={onhover && (() => onhover(tab.value))}
					class="h-7 cursor-pointer border-b-2 border-transparent px-1.5 font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:-outline-offset-3 data-[state=active]:border-primary data-[state=active]:text-foreground"
				>
					{#if content}{@render content(tab)}{:else}{tab.label}{/if}
				</Tabs.Trigger>
			{/each}
		</Tabs.List>
		{@render end?.()}
	</div>
	<Tabs.Content {value} tabindex={-1} class="outline-none">{@render children()}</Tabs.Content>
</Tabs.Root>
