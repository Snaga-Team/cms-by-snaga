<script lang="ts">
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import type { Component, Snippet } from 'svelte';
	import Caption from '../ui/Caption.svelte';
	import RowButton from '../ui/RowButton.svelte';

	/** A field in the canvas of a builder, with the handle that moves it. */
	interface Props {
		/** Makes the ids `card-<key>` and `move-<key>`. */
		key: string;
		/** For the handle and the dragged data. */
		name: string;
		title: string;
		handle: string;
		/** What the marks say, in words. */
		flags: string;
		width: number;
		/** Columns of the grid. */
		span: string;
		icon: Component;
		chosen: boolean;
		/** Being moved, on its own or with others. */
		lifted: boolean;
		mayEdit: boolean;
		/** Of whatever is moving now. */
		moving: { byKeyboard: boolean } | undefined;
		onpick: (byKeyboard: boolean) => void;
		onstep: (by: 1 | -1) => void;
		ondrop: () => void;
		oncancel: () => void;
		/** After a drop by keyboard. */
		onrefocus: () => void;
		onchoose: (event: MouseEvent) => void;
		marks: Snippet;
	}
	let {
		key,
		name,
		title,
		handle,
		flags,
		width,
		span,
		icon: Icon,
		chosen,
		lifted,
		mayEdit,
		moving,
		onpick,
		onstep,
		ondrop,
		oncancel,
		onrefocus,
		onchoose,
		marks,
	}: Props = $props();

	function ondragstart(event: DragEvent) {
		if (!event.dataTransfer) return;
		event.dataTransfer.effectAllowed = 'move';
		// Firefox starts a drag only with data.
		event.dataTransfer.setData('text/plain', name);
		const box = (event.currentTarget as HTMLElement).closest('li')!;
		event.dataTransfer.setDragImage(box, 16, 24);
		// The browser ends the drag if the card changes at once.
		setTimeout(() => onpick(false));
	}
	function onkeydown(event: KeyboardEvent) {
		const isPress = event.key === 'Enter' || event.key === ' ';
		if (!moving) {
			if (!isPress) return;
			onpick(true);
		} else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') onstep(-1);
		else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') onstep(1);
		else if (isPress) {
			ondrop();
			onrefocus();
		} else if (event.key === 'Escape') oncancel();
		else return;
		event.preventDefault();
	}
</script>

<li
	data-key={key}
	class={[
		'relative col-span-12 flex min-h-16 items-center gap-3 border p-3',
		span,
		chosen ? 'border-primary bg-accent' : 'hover:bg-secondary',
		lifted && 'opacity-40',
	]}
>
	{#if mayEdit}
		<!-- Not a button: Firefox does not drag buttons. -->
		<span
			id="move-{key}"
			role="button"
			tabindex="0"
			draggable="true"
			aria-label="Move {name}"
			aria-describedby="move-help"
			aria-pressed={moving?.byKeyboard === true && lifted}
			title="Drag to move, or press Enter and use the arrow keys"
			class="relative z-1 -m-2 flex size-8 shrink-0 cursor-grab items-center justify-center text-muted-foreground hover:text-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground"
			{ondragstart}
			ondragend={oncancel}
			{onkeydown}
			onblur={() => moving?.byKeyboard && oncancel()}
		>
			<GripVertical class="size-4" aria-hidden="true" />
		</span>
	{/if}
	<!-- The button covers the whole card. -->
	<RowButton
		outset
		id="card-{key}"
		aria-pressed={chosen}
		aria-label="{name}, {handle}: {flags}, width {width}%"
		class="flex min-w-0 flex-1 items-center gap-3 text-left"
		onclick={onchoose}
	>
		<Icon class="size-4 shrink-0" aria-hidden="true" />
		<span class="min-w-0 flex-1">
			<span class="block truncate font-medium">{title}</span>
			<Caption verbatim as="span" class="block truncate">
				{handle || 'no handle'}
			</Caption>
		</span>
		<span
			class="flex shrink-0 items-center gap-2 text-muted-foreground *:[svg]:size-4"
			aria-hidden="true"
		>
			{@render marks()}
			<span class="w-9 text-right font-mono text-xs">{width}%</span>
		</span>
	</RowButton>
</li>
