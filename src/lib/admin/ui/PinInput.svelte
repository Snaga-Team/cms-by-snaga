<script lang="ts">
	import { PinInput, REGEXP_ONLY_DIGITS } from 'bits-ui';

	interface Props {
		value: string;
		id: string;
		oncomplete?: () => void;
		'aria-describedby'?: string;
		'aria-invalid'?: true;
	}
	let { value = $bindable(), id, oncomplete, ...input }: Props = $props();
</script>

<!-- One real input under six cells: a pasted code and the hint of a phone keyboard work. -->
<PinInput.Root
	{...input}
	bind:value
	inputId={id}
	maxlength={6}
	pattern={REGEXP_ONLY_DIGITS}
	inputmode="numeric"
	autocomplete="one-time-code"
	pasteTransformer={(text) => text.replace(/\D/g, '')}
	onComplete={oncomplete}
	class="flex items-center gap-3"
>
	{#snippet children({ cells })}
		{#each [cells.slice(0, 3), cells.slice(3)] as half, index (index)}
			{#if index === 1}<span aria-hidden="true" class="h-px w-3 shrink-0 bg-foreground"></span>{/if}
			<div class="flex min-w-0 grow border-y border-l">
				{#each half as cell, position (position)}
					<PinInput.Cell
						{cell}
						class="flex h-10 min-w-0 grow items-center justify-center border-r font-mono text-base data-active:outline-3 data-active:outline-ring/50"
					>
						{cell.char ?? ''}
					</PinInput.Cell>
				{/each}
			</div>
		{/each}
	{/snippet}
</PinInput.Root>
