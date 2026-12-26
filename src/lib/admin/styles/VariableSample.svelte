<script lang="ts">
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import type { VariableView } from '../../server/styles/styles-types.ts';
	import FontSample from '../assets/FontSample.svelte';
	import { typeSample } from './type-sample.ts';

	/** How a variable looks. Its value is written next to it, so a screen reader needs only that. */
	interface Props {
		variable: Pick<VariableView, 'group' | 'value' | 'dark' | 'font'>;
		/** Of the fonts, by id. */
		files: Record<string, AssetRow>;
	}
	let { variable, files }: Props = $props();
	const { group, value, dark, font } = $derived(variable);
	const file = $derived(font?.files.map(({ asset }) => files[asset]).find(Boolean));
	const type = $derived(typeSample(value));
	/** A big size would show only a piece of a letter. */
	const shown = $derived(
		type.property === 'font-size' ? `min(${type.value}, 1.25rem)` : type.value,
	);
</script>

<span class="flex h-7 w-14 shrink-0 items-center overflow-hidden" aria-hidden="true">
	{#if group === 'colors'}
		<span class="flex">
			{#each [value, dark ?? value] as color, index (index)}
				<span
					class={['size-5 border', index > 0 && 'border-l-0']}
					title={index === 0 ? 'Light' : 'Dark'}
					style:background-color={color}
				></span>
			{/each}
		</span>
	{:else if font}
		{#snippet plain()}<span style:font-family={font!.fallback}>Sample</span>{/snippet}
		{#if file}
			<FontSample asset={file} text="Sample" fallback={plain} />
		{:else}
			{@render plain()}
		{/if}
	{:else if group === 'typography'}
		<span
			class="block whitespace-nowrap"
			{@attach (element: HTMLElement) => {
				element.style.cssText = '';
				element.style.setProperty(type.property, shown);
			}}
		>
			Sample
		</span>
	{:else if group === 'spacing'}
		<span class="block h-2 max-w-full bg-primary" style:width={value}></span>
	{:else if group === 'radius'}
		<span class="block size-5 border border-foreground bg-secondary" style:border-radius={value}
		></span>
	{:else}
		<!-- On a light ground in both themes of the CMS: a dark shadow is not seen on a dark one. -->
		<span class="block scheme-light bg-[Canvas] p-1.5">
			<span class="block size-4 bg-[Canvas]" style:box-shadow={value}></span>
		</span>
	{/if}
</span>
