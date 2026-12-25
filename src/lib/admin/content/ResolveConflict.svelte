<script lang="ts">
	import type { Values } from '../../merge.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	interface Props {
		open: boolean;
		/** Fields changed on both sides. */
		fields: { handle: string; label: string }[];
		base: Values;
		mine: Values;
		theirs: Values;
		show: (handle: string, values: Values) => string;
		/** Gets the handles that take the version from the disk. */
		onresolve: (takeTheirs: string[]) => void;
		/** What the other version is. */
		from?: 'disk' | 'shared';
	}
	let {
		open = $bindable(),
		fields,
		base,
		mine,
		theirs,
		show,
		onresolve,
		from = 'disk',
	}: Props = $props();

	let choices = $state<Record<string, string>>({});
	const texts = {
		disk: {
			description:
				'The file changed while you were editing. Select what to keep in your draft. The published version will stay unchanged.',
			theirs: 'On disk',
			choose: 'Use the version on disk',
			note: 'Saving checks the file again and includes the other edits that do not conflict.',
			confirm: 'Save recovered draft',
		},
		shared: {
			description:
				'These edits are only in this browser. Select what goes to the copy that everyone edits.',
			theirs: 'In the shared copy',
			choose: 'Use the shared version',
			note: 'Nothing is saved to the draft until someone saves it.',
			confirm: 'Apply',
		},
	};
	const text = $derived(texts[from]);
	const options = $derived([
		{ value: 'mine', label: 'Use your version' },
		{ value: 'theirs', label: text.choose },
	]);
	const title = $derived(
		fields.length === 1
			? `Resolve changes to ${fields[0]!.label}`
			: `Resolve changes to ${fields.length} fields`,
	);
</script>

<Dialog bind:open {title} class="max-w-140" description={text.description}>
	<div class="flex flex-col gap-6">
		{#each fields as { handle, label } (handle)}
			<section class="flex flex-col gap-4 border-b pb-6" aria-label={label}>
				{#if fields.length > 1}<h3 class="text-base font-semibold">{label}</h3>{/if}
				<dl class="flex flex-col gap-4">
					{#each [['Before either edit', base], [text.theirs, theirs], ['Your version', mine]] as const as [name, values] (name)}
						<div>
							<dt class="text-muted-foreground">{name}</dt>
							<dd
								class="mt-1 max-h-40 overflow-y-auto font-medium wrap-anywhere whitespace-pre-wrap"
							>
								{show(handle, values)}
							</dd>
						</div>
					{/each}
				</dl>
				<Field id="resolve-{handle}" label="Text for the draft">
					{#snippet children(control)}
						<Select
							{...control}
							{options}
							bind:value={() => choices[handle] ?? 'mine', (next) => (choices[handle] = next)}
						/>
					{/snippet}
				</Field>
			</section>
		{/each}
		<p class="text-muted-foreground">
			{text.note}
		</p>
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Compare later</Button>
		<Button
			onclick={() => {
				open = false;
				onresolve(fields.map((f) => f.handle).filter((handle) => choices[handle] === 'theirs'));
				choices = {};
			}}
		>
			{text.confirm}
		</Button>
	{/snippet}
</Dialog>
