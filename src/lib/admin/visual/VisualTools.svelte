<script lang="ts">
	import LayersIcon from '@lucide/svelte/icons/layers';
	import Plus from '@lucide/svelte/icons/plus';
	import Variable from '@lucide/svelte/icons/variable';
	import type { ComponentProps } from 'svelte';
	import type { CanvasView } from './canvas-view.svelte.ts';
	import type { SharedStyles } from '../styles/shared-styles.svelte.ts';
	import { clamp, TOOLS } from './canvas.ts';
	import Button from '../ui/Button.svelte';
	import DragEdge from '../ui/DragEdge.svelte';
	import AddElements from './AddElements.svelte';
	import EditVariable from '../styles/EditVariable.svelte';
	import Layers from './Layers.svelte';
	import VariablesPanel from '../styles/VariablesPanel.svelte';

	/** What stands on the left of the canvas: the tools and the panel of the open one. */
	interface Props extends ComponentProps<typeof Layers> {
		view: CanvasView;
		shared: SharedStyles;
		inert?: boolean;
	}
	let { form, view, shared, structure, title, inert, footer, selected, onselect }: Props = $props();
</script>

<div class="flex" {inert}>
	<div class="flex w-12 shrink-0 flex-col gap-1 border-r bg-card px-1 py-3">
		{#if structure.mayArrange(structure.fieldNear(selected))}
			<Button
				variant="ghost"
				size="icon"
				class="size-10! aria-expanded:bg-muted"
				aria-label="Add elements"
				title="Add elements (A)"
				aria-expanded={structure.adding !== undefined}
				onclick={() => {
					structure.adding = structure.adding ? undefined : {};
					shared.panel = false;
				}}
			>
				<Plus aria-hidden="true" />
			</Button>
		{/if}
		<Button
			variant="ghost"
			size="icon"
			class="size-10! aria-expanded:bg-muted"
			aria-label="Layers"
			title="Layers"
			aria-expanded={view.layers && !structure.adding && !shared.panel}
			onclick={() => {
				view.set({ layers: structure.adding || shared.panel ? true : !view.layers });
				structure.adding = undefined;
				shared.panel = false;
			}}
		>
			<LayersIcon aria-hidden="true" />
		</Button>
		{#if shared.library}
			<Button
				variant="ghost"
				size="icon"
				class="size-10! aria-expanded:bg-muted"
				aria-label="Variables"
				title="Variables"
				aria-expanded={shared.panel && !structure.adding}
				onclick={() => {
					shared.panel = structure.adding ? true : !shared.panel;
					structure.adding = undefined;
				}}
			>
				<Variable aria-hidden="true" />
			</Button>
		{/if}
	</div>
	{#if structure.adding || (shared.panel && shared.library) || view.layers}
		<div class="relative grid shrink-0 grid-cols-1" style:width="{view.tools}px">
			{#if structure.adding}
				{#key structure.adding}<AddElements {form} {view} {structure} {selected} />{/key}
			{:else if shared.panel && shared.library}
				<VariablesPanel {shared} library={shared.library} />
			{:else}
				<Layers
					{form}
					{structure}
					{title}
					overlay={view.overlay && form.isTranslation}
					{selected}
					{footer}
					{onselect}
				/>
			{/if}
			<DragEdge
				label="Width of the left panel"
				value={view.tools}
				range={TOOLS}
				ratio={1}
				onvalue={(width) => view.set({ tools: Math.round(clamp(width, TOOLS)) })}
				class="absolute inset-y-0 -right-1 z-1"
			/>
		</div>
	{/if}
</div>
{#if shared.asked && shared.library}
	{#key shared.asked}<EditVariable {shared} asked={shared.asked} />{/key}
{/if}
