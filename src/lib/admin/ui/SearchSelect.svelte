<script lang="ts" module>
	interface SearchOption {
		value: string;
		/** The one line that the field shows when this is chosen. */
		label: string;
		title: string;
		/** Second line of the option. */
		note?: string;
	}
	export type SearchResult = { options: SearchOption[]; more: boolean } | { failure: string };
</script>

<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import { Combobox } from 'bits-ui';
	import { tick } from 'svelte';
	import Button from './Button.svelte';
	import Caption from './Caption.svelte';

	/** A choice from a list that is too long to show: the server finds by what is typed. */
	interface Props {
		value: string;
		/** Of the chosen one. */
		label: string;
		find: (search: string) => Promise<SearchResult>;
		onchoose: (value: string) => void;
		/** With `clearLabel` the choice can be taken back, and typing takes it back too. */
		onclear?: () => void;
		clearLabel?: string;
		placeholder?: string | undefined;
		/** What the list says when nothing matches. */
		empty: string;
		id: string;
		'aria-describedby'?: string | undefined;
		'aria-invalid'?: true | undefined;
	}
	let { value, label, find, onchoose, onclear, clearLabel, placeholder, empty, ...control }: Props =
		$props();

	let typed = $state<string>();
	let open = $state(false);
	let found = $state.raw<SearchResult>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let asked = 0;
	$effect(() => () => clearTimeout(timer));

	const text = $derived(typed ?? label);
	const options = $derived(found && 'options' in found ? found.options : []);

	async function load(search: string) {
		const turn = ++asked;
		const result = await find(search);
		// A slow answer to an earlier text.
		if (turn === asked) found = result;
	}
	function type(next: string) {
		typed = next;
		onclear?.();
		// By itself it opens on a key, not when a text is pasted.
		open = true;
		clearTimeout(timer);
		timer = setTimeout(() => void load(next), 200);
	}
	function choose(next: string) {
		if (!options.some((one) => one.value === next)) return;
		typed = undefined;
		onchoose(next);
		// Bits UI leaves the name of the option here, also when the field only adds to a list.
		void tick().then(() => {
			const input = document.getElementById(control.id);
			if (input instanceof HTMLInputElement) input.value = text;
		});
	}
	function clear() {
		typed = undefined;
		onclear?.();
		document.getElementById(control.id)?.focus();
	}
	/** The chosen one is not what to search for. */
	function show(next: boolean) {
		open = next;
		if (next) void load(value ? '' : text);
		// A text without a choice would look like a choice.
		else typed = undefined;
	}
</script>

<Combobox.Root
	type="single"
	bind:value={() => value, choose}
	bind:open={() => open, show}
	inputValue={text}
	items={options}
>
	<div class="relative">
		<Combobox.Input
			{...control}
			{placeholder}
			autocomplete="off"
			spellcheck={false}
			oninput={(event) => type(event.currentTarget.value)}
			onclick={(event) => {
				// What is typed next replaces the name of a choice that stays.
				if (!onclear) event.currentTarget.select();
				if (!open) show(true);
			}}
			class="control h-8 w-full pr-8 pl-2"
		/>
		{#if clearLabel && text}
			<Button
				variant="ghost"
				size="icon"
				class="absolute top-0 right-0"
				aria-label={clearLabel}
				onclick={clear}
			>
				<X aria-hidden="true" />
			</Button>
		{/if}
	</div>
	<Combobox.Portal>
		<Combobox.Content
			sideOffset={4}
			class="z-50 max-h-60 w-(--bits-combobox-anchor-width) overflow-y-auto border bg-popover p-1 text-popover-foreground outline-none"
		>
			{#each options as option (option.value)}
				<Combobox.Item
					value={option.value}
					label={option.label}
					class="flex cursor-pointer items-center justify-between gap-4 px-2 py-1.5 outline-none data-highlighted:bg-accent"
				>
					{#snippet children({ selected })}
						<span class="min-w-0">
							<span class="block truncate">{option.title}</span>
							{#if option.note}
								<Caption verbatim as="span" class="block truncate">
									{option.note}
								</Caption>
							{/if}
						</span>
						{#if selected}<Check class="size-4 shrink-0" aria-hidden="true" />{/if}
					{/snippet}
				</Combobox.Item>
			{:else}
				<p class="px-2 py-1.5 text-muted-foreground" role="status">
					{found ? ('failure' in found ? found.failure : empty) : 'Loading…'}
				</p>
			{/each}
			{#if found && 'more' in found && found.more}
				<p class="px-2 py-1.5 text-muted-foreground">There are more. Type to find them.</p>
			{/if}
		</Combobox.Content>
	</Combobox.Portal>
</Combobox.Root>
