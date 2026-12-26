<script lang="ts">
	import type { VariableView } from '../../server/styles/styles-types.ts';

	import { describeFontValue } from './font-value.ts';

	/** A color is seen, everything else is read. */
	let { variable }: { variable: Pick<VariableView, 'group' | 'value' | 'dark' | 'font'> } =
		$props();
	const { group, value, dark } = $derived(variable);
	const shown = $derived(variable.font ? describeFontValue(variable.font) : value);
	const colors = $derived(dark !== undefined && dark !== value ? [value, dark] : [value]);
</script>

{#if group === 'colors'}
	<span class="flex shrink-0" title={colors.join(' / ')}>
		{#each colors as color, index (index)}
			<span class="size-5 border" style:background-color={color} aria-hidden="true"></span>
		{/each}
		<span class="sr-only">{colors.join(', dark ')}</span>
	</span>
{:else}
	<span class="max-w-28 truncate font-mono text-xs text-muted-foreground" title={shown}>
		{shown}
	</span>
{/if}
