<script lang="ts">
	import { Popover } from 'bits-ui';
	import { labelOfProperty } from '../../style-properties.ts';
	import { breakpoints, states, type StyleEntry } from '../../styles.ts';
	import type { Design } from './design.svelte.ts';
	import { count } from '../format.ts';
	import Button from '../ui/Button.svelte';

	/** The values that the chosen part has of its own, behind a count of them. */
	interface Props {
		design: Design;
		/** The values can move into a class. */
		mayClass: boolean;
		onsaveasclass: () => void;
	}
	let { design, mayClass, onsaveasclass }: Props = $props();

	const entries = $derived(design.entries);
	const noun = $derived(design.edit ? 'value' : 'override');
	const placeOf = ({ breakpoint, state }: StyleEntry) =>
		[
			breakpoints.find(({ handle }) => handle === breakpoint)!.label,
			state !== 'default' && states.find(({ handle }) => handle === state)!.label,
		]
			.filter(Boolean)
			.join(' · ');
</script>

{#if entries.length > 0}
	<!-- Here, so that the list is closed when the first override comes after the last one has gone. -->
	{let listing = $state(false)}
	<Popover.Root bind:open={listing}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="ghost" size="sm" class="text-brand-secondary">
					{count(entries.length, noun)}
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Portal>
			<Popover.Content
				align="end"
				sideOffset={4}
				aria-label="Overrides"
				class="z-50 flex max-h-(--bits-popover-content-available-height) w-80 flex-col border bg-popover text-popover-foreground outline-none"
			>
				<h3 class="border-b p-4 text-base font-semibold">
					{count(entries.length, noun)}
				</h3>
				<ul class="min-h-0 flex-1 overflow-y-auto p-2">
					{#each entries as entry (`${placeOf(entry)} ${entry.property}`)}
						<li class="flex items-center gap-2 px-2 py-1">
							<span class="min-w-0 flex-1">
								<span class="block truncate">{labelOfProperty(entry.property)}</span>
								<span class="block truncate text-xs text-muted-foreground">
									{placeOf(entry)} · {design.show(entry.value)}
								</span>
							</span>
							{#if !design.readonly}
								<Button
									variant="ghost"
									size="sm"
									aria-label="Reset {labelOfProperty(entry.property)}, {placeOf(entry)}"
									onclick={() => design.reset([entry])}
								>
									Reset
								</Button>
							{/if}
						</li>
					{/each}
				</ul>
				{#if !design.readonly}
					<div class="flex flex-wrap gap-2 border-t p-4">
						<Button variant="outline" onclick={() => design.reset(entries)}>Reset all</Button>
						{#if mayClass}
							<Button
								onclick={() => {
									listing = false;
									onsaveasclass();
								}}
							>
								Save as class
							</Button>
							{#if design.lastClass}
								<Button
									variant="outline"
									title="Moves the overrides into the class, for everything that has it"
									onclick={() => {
										listing = false;
										void design.updateClass(design.lastClass!.handle);
									}}
								>
									Update {design.lastClass.title}
								</Button>
							{/if}
						{/if}
					</div>
				{/if}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
{/if}
