<script lang="ts" module>
	type Reach = 'side' | 'pair' | 'all';
	/** For all elements: who sets both sides once usually does it again. */
	let reach = $state<Reach>('side');
</script>

<script lang="ts">
	import { Popover } from 'bits-ui';
	import type { StyleRow } from '../../style-properties.ts';
	import type { Cell, Design } from './design.svelte.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import SourceList from './SourceList.svelte';
	import StyleControl from './StyleControl.svelte';

	/** Margin around padding, as on the page. Each side is a button with its value. */
	interface Props {
		design: Design;
		shared: SharedStyles;
		padding: StyleRow;
		margin: StyleRow;
	}
	let { design, shared, padding, margin }: Props = $props();

	const sides = ['top', 'right', 'bottom', 'left'] as const;
	type Side = (typeof sides)[number];
	/** The whole room of the side takes the click, with corners cut as on a frame. */
	const shapes: Record<Side, string> = {
		top: 'inset-x-0 top-0 h-7 [clip-path:polygon(0_0,100%_0,calc(100%-3rem)_100%,3rem_100%)] bg-foreground/4',
		bottom:
			'inset-x-0 bottom-0 h-7 [clip-path:polygon(3rem_0,calc(100%-3rem)_0,100%_100%,0_100%)] bg-foreground/4',
		left: 'inset-y-0 left-0 w-12 [clip-path:polygon(0_0,100%_1.75rem,100%_calc(100%-1.75rem),0_100%)] bg-foreground/8',
		right:
			'inset-y-0 right-0 w-12 [clip-path:polygon(0_1.75rem,100%_0,100%_100%,0_calc(100%-1.75rem))] bg-foreground/8',
	};
	const pairOf = (side: Side): Side[] =>
		side === 'left' || side === 'right' ? ['left', 'right'] : ['top', 'bottom'];
	const reaches = (side: Side) => [
		{ value: 'side' as const, label: 'This side' },
		{ value: 'pair' as const, label: pairOf(side)[0] === 'left' ? 'Left, right' : 'Top, bottom' },
		{ value: 'all' as const, label: 'All sides' },
	];
	/** `20px` is only `20`: almost all of them are pixels. */
	const short = ({ seen, css, variable }: Cell) =>
		variable
			? variable.title
			: css === 'auto'
				? 'Auto'
				: seen.replace(/^(-?[\d.]+)px$/, '$1') || '0';
	const common = ['0', '4px', '8px', '12px', '16px', '24px', '32px', '48px', '64px'];

	let open = $state<string>();
	/** The window of a side stands next to the whole frame and does not cover it. */
	let box = $state<HTMLElement | null>(null);
	const isCentered = $derived(
		['margin-left', 'margin-right'].every((one) => design.cell('', [one]).css === 'auto'),
	);
	const isAnyWidth = $derived(
		design.cell('', ['width']).css === 'auto' && design.cell('', ['max-width']).css === 'none',
	);
</script>

{#snippet frame(name: 'margin' | 'padding', row: StyleRow)}
	<span
		class="pointer-events-none absolute top-1 left-1.5 z-1 text-[0.625rem] leading-none font-medium tracking-wide text-muted-foreground uppercase"
		aria-hidden="true"
	>
		{row.label}
	</span>
	{#each sides as side (side)}
		{const property = $derived(`${name}-${side}`)}
		{const cell = $derived(design.cell(`${row.label} ${side}`, [property]))}
		{const put = (value: Parameters<typeof design.put>[1]) => {
			const chosen = reach === 'side' ? [side] : reach === 'pair' ? pairOf(side) : sides;
			design.put(
				chosen.map((one) => `${name}-${one}`),
				value,
			);
		}}
		<Popover.Root
			bind:open={() => open === property, (next) => (open = next ? property : undefined)}
		>
			<Popover.Trigger>
				{#snippet child({ props })}
					<button
						{...props}
						type="button"
						aria-label="{cell.label}: {cell.inherited || '0px'}{cell.isOwn ? ', changed here' : ''}"
						title="{cell.label}: {cell.inherited}"
						class={[
							'group absolute flex cursor-pointer items-center justify-center text-xs outline-none hover:bg-brand-secondary/10',
							shapes[side],
						]}
					>
						<span
							class={[
								'max-w-11 truncate border border-transparent px-1 group-focus-visible:border-ring group-aria-expanded:border-brand-secondary',
								cell.isOwn && 'bg-brand-secondary/15 font-medium text-brand-secondary',
							]}
						>
							{short(cell)}
						</span>
					</button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Content
					side="left"
					customAnchor={box}
					align="center"
					sideOffset={8}
					collisionPadding={8}
					aria-label={cell.label}
					class="z-50 flex max-h-(--bits-popover-content-available-height) w-72 flex-col gap-3 overflow-y-auto border bg-popover p-4 text-popover-foreground outline-none"
				>
					<h4 class="font-semibold">{cell.label}</h4>
					{#if !design.readonly}
						<div class="flex items-start gap-2">
							<StyleControl {design} {shared} {row} {cell} onset={put} autofocus />
						</div>
						<div role="group" aria-label="Common values" class="grid grid-cols-5 gap-1">
							{#each name === 'margin' ? [...common, 'auto'] : [...common, '96px'] as value (value)}
								<Button
									variant="outline"
									size="sm"
									class="px-0! aria-pressed:border-brand-secondary aria-pressed:text-brand-secondary"
									aria-pressed={cell.css === value || (value === '0' && cell.css === '0px')}
									onclick={() => put(value)}
								>
									{value === 'auto' ? 'Auto' : value.replace('px', '')}
								</Button>
							{/each}
						</div>
						<div role="group" aria-label="Applies to" class="flex gap-0.5 bg-secondary p-0.5">
							{#each reaches(side) as one (one.value)}
								<button
									type="button"
									aria-pressed={reach === one.value}
									class="h-7 flex-1 cursor-pointer text-xs text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:font-medium aria-pressed:text-foreground"
									onclick={() => (reach = one.value)}
								>
									{one.label}
								</button>
							{/each}
						</div>
					{/if}
					<div>
						<SourceList
							{design}
							properties={cell.properties}
							isOwn={cell.isOwn}
							onreset={() => put(null)}
						/>
					</div>
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	{/each}
{/snippet}

<div
	bind:this={box}
	class="relative border"
	role="group"
	aria-label="Spacing"
	data-style="spacing-box"
>
	{@render frame('margin', margin)}
	<div class="px-12 py-7">
		<div class="relative border bg-background px-12 py-7">
			{@render frame('padding', padding)}
			<div class="h-5 border bg-secondary"></div>
		</div>
	</div>
</div>
{#if isCentered && isAnyWidth}
	<p class="bg-secondary p-2 text-xs text-muted-foreground">
		Auto margins center only an element with a width of its own.
	</p>
{/if}
