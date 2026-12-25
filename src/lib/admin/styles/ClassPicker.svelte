<script lang="ts">
	import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from '@lucide/svelte';
	import { Popover } from 'bits-ui';
	import { labelOfProperty } from '../../style-properties.ts';
	import { ROOT, entriesOf, type StyleEntry } from '../../styles.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Input from '../ui/Input.svelte';

	/** Shared classes of one part. A later one is stronger. */
	interface Props {
		shared: SharedStyles;
		/** Handles in their order. */
		applied: readonly string[];
		readonly: boolean;
		onchange: (classes: string[]) => void;
	}
	let { shared, applied, readonly, onchange }: Props = $props();

	const titleOf = (handle: string) => shared.classes.get(handle)?.title ?? `${handle} (gone)`;
	let search = $state('');
	const others = $derived(
		[...shared.classes.values()].filter(
			({ handle, title }) =>
				!applied.includes(handle) && title.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const placeOf = ({ breakpoint, state, property }: StyleEntry) =>
		`${breakpoint} ${state} ${property}`;
	/** `Rounded overrides the radius from Large.` */
	const conflicts = $derived.by(() => {
		const entries = applied.map((handle) =>
			entriesOf({ [ROOT]: shared.classes.get(handle)?.styles ?? {} }),
		);
		return applied.flatMap((later, index) =>
			applied.slice(0, index).flatMap((earlier, at) => {
				const places = new Set(entries[at]!.map(placeOf));
				const same = entries[index]!.filter((entry) => places.has(placeOf(entry)));
				const names = [...new Set(same.map(({ property }) => labelOfProperty(property)))];
				if (names.length === 0) return [];
				const more = names.length > 2 ? ` and ${names.length - 2} more` : '';
				return `${titleOf(later)} overrides ${names.slice(0, 2).join(', ')}${more} from ${titleOf(earlier)}.`;
			}),
		);
	});
	function move(index: number, by: number) {
		const next = [...applied];
		const [one] = next.splice(index, 1);
		next.splice(index + by, 0, one!);
		onchange(next);
	}
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<button
				{...props}
				type="button"
				aria-label="Classes: {applied.map(titleOf).join(', ') || 'none'}"
				class="control flex h-8 cursor-pointer items-center justify-between gap-2 px-3 text-left"
			>
				<span class={['truncate', applied.length === 0 && 'text-muted-foreground']}>
					{applied.map(titleOf).join(', ') || 'No classes'}
				</span>
				<ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
			</button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			align="start"
			sideOffset={4}
			aria-label="Classes"
			class="z-50 flex max-h-(--bits-popover-content-available-height) w-80 flex-col gap-3 overflow-y-auto border bg-popover p-4 text-popover-foreground outline-none"
		>
			{#if applied.length > 0}
				<ol aria-label="Classes of the element, the strongest last">
					{#each applied as handle, index (handle)}
						{const title = $derived(titleOf(handle))}
						<li class="flex items-center gap-1 py-0.5">
							<span class="min-w-0 flex-1 truncate">
								{title}
								{#if shared.classes.get(handle)?.live === undefined}
									<span class="text-xs text-muted-foreground"> · Not published</span>
								{/if}
							</span>
							{#if !readonly}
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label="Move {title} up"
									disabled={index === 0}
									onclick={() => move(index, -1)}
								>
									<ArrowUp aria-hidden="true" />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label="Move {title} down"
									disabled={index === applied.length - 1}
									onclick={() => move(index, 1)}
								>
									<ArrowDown aria-hidden="true" />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label="Remove {title}"
									onclick={() => onchange(applied.filter((one) => one !== handle))}
								>
									<X aria-hidden="true" />
								</Button>
							{/if}
						</li>
					{/each}
				</ol>
				{#each conflicts as text (text)}<p class="text-muted-foreground">{text}</p>{/each}
			{/if}
			{#if !readonly}
				{#if shared.classes.size > 0}
					<Input
						type="search"
						aria-label="Find a class"
						placeholder="Find a class"
						bind:value={search}
					/>
					<ul aria-label="Other classes">
						{#each others as { handle, title, live } (handle)}
							<li>
								<button
									type="button"
									aria-label="Add {title}"
									class="flex min-h-8 w-full cursor-pointer items-center gap-2 px-2 text-left hover:bg-accent"
									onclick={() => onchange([...applied, handle])}
								>
									<Plus class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
									<span class="min-w-0 flex-1 truncate">{title}</span>
									{#if !live}<span class="text-xs text-muted-foreground">Not published</span>{/if}
								</button>
							</li>
						{:else}
							<li class="text-muted-foreground">No other class.</li>
						{/each}
					</ul>
				{:else}
					<p class="text-muted-foreground">
						There are no classes yet. Change the element and choose Save as class in its overrides.
					</p>
				{/if}
			{/if}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
