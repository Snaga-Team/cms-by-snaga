<script lang="ts">
	import { Editor, Node, type JSONContent } from '@tiptap/core';
	import StarterKit from '@tiptap/starter-kit';
	import { Popover } from 'bits-ui';
	import { untrack } from 'svelte';
	import type { SeoVariable } from '../../server/seo/seo-types.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Corners from '../ui/Corners.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	/** One line of text with variables. It is stored as `{title} — {site_name}`. */
	interface Props {
		value: string;
		/** Shown while the value is empty. */
		behind: string;
		label: string;
		variables: SeoVariable[];
		readonly: boolean;
		control: {
			id: string;
			'aria-describedby': string | undefined;
			'aria-invalid': true | undefined;
		};
		onchange: (value: string) => void;
	}
	let { value, behind, label, variables, readonly, control, onchange }: Props = $props();

	let place: HTMLElement;
	let editor = $state.raw<Editor>();
	let open = $state(false);
	let search = $state('');
	/** The person has removed everything and may type something else. */
	let isCleared = $state(false);
	const shown = $derived(value || (isCleared ? '' : behind));

	const labelOf = (name: string) =>
		variables.find((one) => one.name === name)?.label ?? `{${name}}`;
	const groups = $derived(
		(['System', 'Entry fields', 'Globals'] as const)
			.map((group) => ({
				group,
				found: variables.filter(
					(one) =>
						one.group === group &&
						`${one.label} ${one.name}`.toLowerCase().includes(search.trim().toLowerCase()),
				),
			}))
			.filter(({ found }) => found.length > 0),
	);

	const PARTS = /(\{[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\})/i;
	const contentOf = (template: string): JSONContent[] =>
		template
			.replace(/\s+/g, ' ')
			.split(PARTS)
			.filter(Boolean)
			.map((part) =>
				PARTS.test(part)
					? { type: 'variable', attrs: { name: part.slice(1, -1) } }
					: { type: 'text', text: part },
			);
	const docOf = (template: string): JSONContent => ({
		type: 'doc',
		content: [{ type: 'paragraph', content: contentOf(template) }],
	});
	const read = (from: Editor) => from.getText();

	const Variable = Node.create({
		name: 'variable',
		group: 'inline',
		inline: true,
		atom: true,
		addAttributes: () => ({ name: { default: '' } }),
		renderText: ({ node }) => `{${node.attrs.name}}`,
		renderHTML: ({ node }) => [
			'span',
			{ class: 'mx-0.5 inline-block bg-secondary px-2 text-xs leading-6' },
			labelOf(node.attrs.name),
		],
	});

	$effect(() => {
		const made = untrack(
			() =>
				new Editor({
					element: place,
					content: docOf(shown),
					extensions: [
						StarterKit.configure({
							blockquote: false,
							bold: false,
							bulletList: false,
							code: false,
							codeBlock: false,
							hardBreak: false,
							heading: false,
							horizontalRule: false,
							italic: false,
							link: false,
							listItem: false,
							listKeymap: false,
							orderedList: false,
							strike: false,
							trailingNode: false,
							underline: false,
						}),
						Variable,
					],
					onUpdate: ({ editor }) => {
						const text = read(editor);
						isCleared = text.trim() === '';
						onchange(isCleared ? '' : text);
					},
					onBlur: () => (isCleared = false),
				}),
		);
		editor = made;
		return () => {
			made.destroy();
			editor = undefined;
		};
	});
	$effect(() => {
		if (editor && read(editor) !== shown && !(isCleared && read(editor).trim() === '')) {
			editor.commands.setContent(docOf(shown), { emitUpdate: false });
		}
	});
	$effect(() => {
		editor?.setOptions({
			editable: !readonly,
			editorProps: {
				attributes: {
					id: control.id,
					role: 'textbox',
					'aria-label': label,
					'aria-readonly': String(readonly),
					...(control['aria-describedby'] && { 'aria-describedby': control['aria-describedby'] }),
					...(control['aria-invalid'] && { 'aria-invalid': 'true' }),
					class: 'control min-h-10 px-2 py-1.25 leading-7',
				},
				// It is one line.
				handleKeyDown: (_, { key }) => key === 'Enter',
				handlePaste: (_, { clipboardData }) => {
					const text = clipboardData?.getData('text/plain') ?? '';
					editor?.commands.insertContent(contentOf(text));
					return true;
				},
				handleDrop: () => true,
			},
		});
	});

	function insert(name: string) {
		open = false;
		editor?.chain().focus().insertContent({ type: 'variable', attrs: { name } }).run();
	}
</script>

<div class="flex flex-wrap items-start gap-2">
	<div bind:this={place} class="min-w-60 flex-1"></div>
	{#if !readonly}
		<Popover.Root bind:open onOpenChange={() => (search = '')}>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="h-10">Insert variable</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Content
					align="end"
					sideOffset={4}
					class="z-50 flex max-h-[min(25rem,var(--bits-popover-content-available-height))] w-80 max-w-[calc(100vw-2rem)] flex-col gap-4 overflow-y-auto border bg-popover p-4 text-popover-foreground outline-none"
					onCloseAutoFocus={(event) => {
						// Back to the place in the text where the variable goes.
						event.preventDefault();
						editor?.commands.focus();
					}}
				>
					<Field id="{control.id}-search" label="Search variables">
						{#snippet children(input)}
							<Input {...input} bind:value={search} autocomplete="off" />
						{/snippet}
					</Field>
					{#each groups as { group, found } (group)}
						<div role="group" aria-label={group}>
							<Caption tracked class="mb-2">
								{group}
							</Caption>
							<div class="flex flex-wrap gap-2">
								{#each found as { name, label } (name)}
									<Button variant="outline" size="sm" onclick={() => insert(name)}>{label}</Button>
								{/each}
							</div>
						</div>
					{:else}
						<p class="text-muted-foreground" role="status">No variable matches</p>
					{/each}
					<Corners />
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	{/if}
</div>
