<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import Button from '../ui/Button.svelte';
	import Input from '../ui/Input.svelte';

	/** A list of labelled values, such as the options of a select or the colors of a palette. */
	interface Props {
		/** Makes the ids `setting-<name>` and `setting-<name>-<index>-label`. */
		name: string;
		legend: string;
		addLabel: string;
		rows: { value: string; label: string }[];
		/** The values are colors. */
		colors?: boolean;
		readonly: boolean;
		error: string | undefined;
		labelError: (index: number) => string | undefined;
		valueError?: (index: number) => string | undefined;
		onchange: (rows: { value: string; label: string }[]) => void;
		onadd: () => void;
		onmove: (index: number, by: 1 | -1) => void;
	}
	let {
		name,
		legend,
		addLabel,
		rows,
		colors = false,
		readonly,
		error,
		labelError,
		valueError,
		onchange,
		onadd,
		onmove,
	}: Props = $props();
</script>

<fieldset id="setting-{name}" tabindex="-1">
	<legend class="mb-2 font-medium">{legend}</legend>
	<ul class="flex flex-col gap-2">
		{#each rows as row, index (index)}
			<li class="flex items-center gap-1">
				<Input
					id="setting-{name}-{index}-label"
					aria-label="Label {index + 1}"
					aria-invalid={labelError(index) ? true : undefined}
					value={row.label}
					oninput={(event) =>
						onchange(rows.with(index, { ...row, label: event.currentTarget.value }))}
					placeholder="Label"
					{readonly}
					autocomplete="off"
				/>
				{#if colors}
					<input
						type="color"
						aria-label="Color {index + 1}"
						value={row.value}
						disabled={readonly}
						oninput={(event) =>
							onchange(rows.with(index, { ...row, value: event.currentTarget.value }))}
						class="h-8 w-10 shrink-0 cursor-pointer border border-input bg-background p-1"
					/>
				{:else}
					<Input
						aria-label="Value {index + 1}"
						aria-invalid={valueError?.(index) ? true : undefined}
						class="font-mono text-xs"
						value={row.value}
						oninput={(event) =>
							onchange(rows.with(index, { ...row, value: event.currentTarget.value }))}
						placeholder="value"
						{readonly}
						autocomplete="off"
						spellcheck={false}
					/>
				{/if}
				{#if !readonly}
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Move {row.label} up"
						disabled={index === 0}
						onclick={() => onmove(index, -1)}
					>
						<ArrowUp aria-hidden="true" />
					</Button>
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Move {row.label} down"
						disabled={index === rows.length - 1}
						onclick={() => onmove(index, 1)}
					>
						<ArrowDown aria-hidden="true" />
					</Button>
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Remove {row.label}"
						onclick={() => {
							onchange(rows.toSpliced(index, 1));
							document.getElementById(`setting-${name}`)?.focus();
						}}
					>
						<X aria-hidden="true" />
					</Button>
				{/if}
			</li>
		{/each}
	</ul>
	{#if error}<p class="mt-2 text-danger-text">{error}</p>{/if}
	{#if !readonly}
		<Button variant="outline" size="sm" class="mt-2" onclick={onadd}>
			<Plus aria-hidden="true" />
			{addLabel}
		</Button>
	{/if}
</fieldset>
