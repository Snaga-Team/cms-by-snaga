<script lang="ts" generics="Value extends string">
	/** Ways to look at the same thing. */
	interface Props {
		label: string;
		options: readonly { value: Value; label: string }[];
		value: Value;
	}
	let { label, options, value = $bindable() }: Props = $props();
</script>

<div role="group" aria-label={label} class="flex gap-1">
	{#each options as option (option.value)}
		<button
			type="button"
			aria-pressed={value === option.value}
			onclick={() => (value = option.value)}
			class="h-7 cursor-pointer border-b-2 border-transparent px-1.5 font-medium whitespace-nowrap text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
		>
			{option.label}
		</button>
	{/each}
</div>
