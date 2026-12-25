<script lang="ts">
	import type { ClassValue } from 'svelte/elements';

	/** An edge that changes a width: with the pointer, or with the arrow keys. */
	interface Props {
		label: string;
		value: number;
		range: readonly [number, number];
		/** How much of the value one pixel to the right is. */
		ratio: number;
		onvalue: (value: number) => void;
		onhold?: (on: boolean) => void;
		class?: ClassValue;
	}
	let { label, value, range, ratio, onvalue, onhold, class: className }: Props = $props();

	let start: { x: number; value: number } | undefined;
	function onkeydown(event: KeyboardEvent) {
		const step = event.shiftKey ? 50 : 10;
		const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (side === undefined) return;
		event.preventDefault();
		onvalue(value + side * step * Math.sign(ratio));
	}
	function release() {
		if (!start) return;
		start = undefined;
		onhold?.(false);
	}
</script>

<div
	role="slider"
	aria-label={label}
	aria-orientation="horizontal"
	aria-valuenow={value}
	aria-valuemin={range[0]}
	aria-valuemax={range[1]}
	aria-valuetext="{value} px"
	tabindex="0"
	class={['w-2 cursor-ew-resize touch-none', className]}
	onpointerdown={(event) => {
		if (event.button !== 0) return;
		start = { x: event.clientX, value };
		event.currentTarget.setPointerCapture(event.pointerId);
		onhold?.(true);
	}}
	onpointermove={(event) => {
		if (start) onvalue(start.value + (event.clientX - start.x) * ratio);
	}}
	onlostpointercapture={release}
	{onkeydown}
></div>
