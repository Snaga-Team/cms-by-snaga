<script lang="ts">
	import Bold from '@lucide/svelte/icons/letter-b';
	import Code from '@lucide/svelte/icons/code';
	import Heading2 from '@lucide/svelte/icons/heading-2';
	import Heading3 from '@lucide/svelte/icons/heading-3';
	import Heading4 from '@lucide/svelte/icons/heading-4';
	import ImageIcon from '@lucide/svelte/icons/image';
	import Italic from '@lucide/svelte/icons/italic';
	import Link from '@lucide/svelte/icons/link';
	import List from '@lucide/svelte/icons/list';
	import ListOrdered from '@lucide/svelte/icons/list-ordered';
	import Quote from '@lucide/svelte/icons/quote';
	import Strikethrough from '@lucide/svelte/icons/strikethrough';
	import { Editor } from '@tiptap/core';
	import Collaboration from '@tiptap/extension-collaboration';
	import StarterKit from '@tiptap/starter-kit';
	import { NodeSelection } from '@tiptap/pm/state';
	import { insertPoint } from '@tiptap/pm/transform';
	import { ySyncPluginKey } from '@tiptap/y-tiptap';
	import { tick, untrack, type Component, type ComponentProps } from 'svelte';
	import { ANY_CONTAINER, assetTypes, isImage, type AssetType } from '../../asset-types.ts';
	import { isMenuUrl } from '../../menu.ts';
	import {
		extraFeatures,
		HEADING_LEVELS,
		imageOf,
		isRichText,
		richTextFeatures,
		richTextProblem,
		type RichText,
		type RichTextFeature,
		type RichTextNode,
	} from '../../rich-text.ts';
	import type { Field as FieldDefinition } from '../../server/blueprints/blueprint-schema.ts';
	import { same } from '../../merge.ts';
	import { isEmpty } from '../../is-empty.ts';
	import { cleanNode } from '../../shared-text.ts';
	import type { SharedEditing } from './draft-form.svelte.ts';
	import type AssetsField from '../assets/AssetsField.svelte';
	import ChooseAssets from '../assets/ChooseAssets.svelte';
	import RichTextImage from './RichTextImage.svelte';
	import { imageNode } from './rich-text-image.ts';
	import { stubNode } from './rich-text-stub.ts';
	import Button from '../ui/Button.svelte';
	import Input from '../ui/Input.svelte';

	/** Formatted text. It is stored as a tree of nodes, never as HTML. */
	interface Props {
		field: Extract<FieldDefinition, { type: 'rich_text' }>;
		value: unknown;
		readonly: boolean;
		/** The text lives there, and `value` only follows it. */
		shared?: SharedEditing | undefined;
		control: { id: string; 'aria-describedby': string | undefined; 'aria-invalid'?: true };
		/** For the pictures in the text. */
		library: Pick<
			ComponentProps<typeof AssetsField>,
			'files' | 'locale' | 'originLocale' | 'seesLibrary' | 'onfiles'
		>;
		/** An element of the site that becomes the editor. Here is only the toolbar then. */
		mount?: HTMLElement | undefined;
	}
	let { field, value = $bindable(), readonly, shared, control, library, mount }: Props = $props();

	const problem = $derived(isEmpty(value) ? undefined : richTextProblem(value));
	const allowed = $derived(field.allow ?? richTextFeatures);
	/** Also what is already in the text: the editor drops what it does not know. */
	const features = $derived(
		[...allowed, ...(isRichText(value) ? extraFeatures(value, allowed) : [])].sort().join(),
	);

	let place = $state<HTMLElement>();
	let editor = $state.raw<Editor>();
	/** Grows with every change in the editor, so that the buttons follow the cursor. */
	let step = $state(0);

	const read = (from: Editor): RichText | undefined => {
		const text = {
			type: 'doc' as const,
			content: (from.getJSON().content as RichTextNode[]).map(cleanNode),
		};
		return isEmpty(text) ? undefined : text;
	};
	const drawn = new Set<() => void>();
	$effect(() => {
		void library.files;
		for (const draw of drawn) draw();
	});

	const empty: RichText = { type: 'doc', content: [{ type: 'paragraph' }] };
	const contentOf = (stored: unknown) => (isRichText(stored) && !isEmpty(stored) ? stored : empty);

	$effect(() => {
		const known = features.split(',');
		const has = (feature: RichTextFeature) => known.includes(feature);
		const element = mount ? { mount } : place;
		if (!element || problem) return;
		const together = shared;
		// It reports its first changes at once, and they must not start this effect again.
		const make = () =>
			new Editor({
				element,
				...(!together && { content: contentOf($state.snapshot(value)) }),
				// A text that this editor cannot show stays in the shared copy.
				enableContentCheck: together !== undefined,
				editable: !readonly,
				extensions: [
					StarterKit.configure({
						heading: has('heading') && { levels: [...HEADING_LEVELS] },
						link: has('link') && {
							openOnClick: false,
							autolink: false,
							isAllowedUri: (url) => isMenuUrl(url),
						},
						...(!has('bold') && { bold: false as const }),
						...(!has('italic') && { italic: false as const }),
						...(!has('strike') && { strike: false as const }),
						...(!has('code') && { code: false as const, codeBlock: false as const }),
						...(!has('quote') && { blockquote: false as const }),
						...(!has('bullet_list') && { bulletList: false as const }),
						...(!has('ordered_list') && { orderedList: false as const }),
						...(!has('bullet_list') &&
							!has('ordered_list') && { listItem: false as const, listKeymap: false as const }),
						underline: false,
						horizontalRule: false,
						// It would change the text without anyone typing.
						trailingNode: false,
						...(together && { undoRedo: false as const }),
					}),
					stubNode(),
					...(has('image')
						? [
								imageNode({
									fileOf: (id) => library.files[id],
									isOnPage: mount !== undefined,
									drawn,
								}),
							]
						: []),
					...(together
						? [
								Collaboration.configure({
									fragment: together.fragment,
									yUndoOptions: { undoManager: together.undo },
								}),
							]
						: []),
				],
				onUpdate: ({ editor }) => {
					if (!together) value = read(editor);
				},
				onTransaction: () => step++,
				...(mount && { autofocus: 'all' as const }),
			});
		const made = untrack(make);
		together?.undo.addTrackedOrigin(ySyncPluginKey);
		editor = made;
		return () => {
			made.destroy();
			// The editor stops the history, but the field may only be in a closed tab.
			(together?.undo as { restore?: () => void } | undefined)?.restore?.();
			editor = undefined;
		};
	});
	// Undo of all edits, or a version from the disk.
	$effect(() => {
		if (shared) return;
		const next = contentOf($state.snapshot(value));
		if (editor && !same(read(editor), cleanNode({ ...next } as RichTextNode))) {
			editor.commands.setContent(next, { emitUpdate: false });
		}
	});
	$effect(() => {
		editor?.setOptions({
			editable: !readonly,
			editorProps: {
				attributes: {
					id: control.id,
					role: 'textbox',
					'aria-multiline': 'true',
					'aria-label': field.label,
					'aria-readonly': String(readonly),
					...(control['aria-describedby'] && { 'aria-describedby': control['aria-describedby'] }),
					...(control['aria-invalid'] && { 'aria-invalid': 'true' }),
					...(mount
						? { style: 'white-space: pre-wrap; outline: none' }
						: { class: 'control min-h-40 px-3 py-2' }),
				},
			},
		});
	});

	interface Tool {
		feature: RichTextFeature;
		label: string;
		icon: Component;
		isOn: (editor: Editor) => boolean;
		run: (editor: Editor) => void;
	}
	const mark = (feature: 'bold' | 'italic' | 'strike', label: string, icon: Component): Tool => ({
		feature,
		label,
		icon,
		isOn: (from) => from.isActive(feature),
		run: (from) => from.chain().focus().toggleMark(feature).run(),
	});
	const headingIcons = [Heading2, Heading3, Heading4];
	const tools: Tool[] = [
		...HEADING_LEVELS.map((level, index): Tool => ({
			feature: 'heading',
			label: `Heading ${level}`,
			icon: headingIcons[index]!,
			isOn: (from) => from.isActive('heading', { level }),
			run: (from) => from.chain().focus().toggleHeading({ level }).run(),
		})),
		mark('bold', 'Bold', Bold),
		mark('italic', 'Italic', Italic),
		mark('strike', 'Strikethrough', Strikethrough),
		{
			feature: 'link',
			label: 'Link',
			icon: Link,
			isOn: (from) => from.isActive('link'),
			run: openLink,
		},
		{
			feature: 'bullet_list',
			label: 'Bulleted list',
			icon: List,
			isOn: (from) => from.isActive('bulletList'),
			run: (from) => from.chain().focus().toggleBulletList().run(),
		},
		{
			feature: 'ordered_list',
			label: 'Numbered list',
			icon: ListOrdered,
			isOn: (from) => from.isActive('orderedList'),
			run: (from) => from.chain().focus().toggleOrderedList().run(),
		},
		{
			feature: 'quote',
			label: 'Quote',
			icon: Quote,
			isOn: (from) => from.isActive('blockquote'),
			run: (from) => from.chain().focus().toggleBlockquote().run(),
		},
		{
			feature: 'code',
			label: 'Code block',
			icon: Code,
			isOn: (from) => from.isActive('codeBlock'),
			run: (from) => from.chain().focus().toggleCodeBlock().run(),
		},
		{
			feature: 'image',
			label: 'Image',
			icon: ImageIcon,
			isOn: (from) => from.isActive('image'),
			run: () => (choosing = true),
		},
	];
	const shown = $derived(
		tools.filter(
			({ feature }) =>
				features.split(',').includes(feature) && (feature !== 'image' || library.seesLibrary),
		),
	);
	const isOn = (tool: Tool) => step >= 0 && editor !== undefined && tool.isOn(editor);

	// ——— Pictures ———

	let choosing = $state(false);
	/** The picture that is selected in the text. */
	const image = $derived.by(() => {
		if (step < 0 || !editor) return undefined;
		const { selection } = editor.state;
		return selection instanceof NodeSelection
			? imageOf(selection.node.toJSON() as RichTextNode)
			: undefined;
	});
	/** The picture stays selected. */
	function setInImage(values: Partial<Record<'asset' | 'alt' | 'caption', string>>) {
		editor?.commands.command(({ tr }) => {
			for (const [name, text] of Object.entries(values)) {
				tr.setNodeAttribute(tr.selection.from, name, text || null);
			}
			return true;
		});
	}
	/** After what is selected: a picture never replaces a text. */
	function insertImage(asset: string) {
		if (!editor) return;
		// The words belong to the picture that was there.
		if (image) return setInImage({ asset, alt: image.asset === asset ? (image.alt ?? '') : '' });
		const { doc, selection, schema } = editor.state;
		const isInEmpty = selection.empty && selection.$to.parent.content.size === 0;
		const at =
			(isInEmpty ? undefined : insertPoint(doc, selection.to, schema.nodes.image!)) ?? selection.to;
		editor
			.chain()
			.insertContentAt(at, { type: 'image', attrs: { asset } })
			.command(({ tr }) => {
				let place: number | undefined;
				tr.doc.descendants((node, pos) => {
					if (place === undefined && pos >= at - 1 && node.attrs.asset === asset) place = pos;
				});
				if (place !== undefined) tr.setSelection(NodeSelection.create(tr.doc, place));
				return true;
			})
			.run();
	}

	let href = $state<string>();
	let linkError = $state('');
	async function openLink(from: Editor) {
		linkError = '';
		href = String(from.getAttributes('link').href ?? '');
		await tick();
		document.getElementById(`${control.id}-href`)?.focus();
	}
	function applyLink() {
		const url = (href ?? '').trim();
		if (!editor) return;
		if (url && !isMenuUrl(url)) {
			linkError = 'Use https://…, /path, #part, mailto: or tel:';
			return;
		}
		const chain = editor.chain().focus().extendMarkRange('link');
		if (!url) chain.unsetLink().run();
		else if (editor.state.selection.empty && !editor.isActive('link')) {
			// Nothing is selected, so the address is the text.
			chain
				.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] })
				.run();
		} else chain.setLink({ href: url }).run();
		href = undefined;
	}
	function closeLink() {
		href = undefined;
		editor?.commands.focus();
	}
</script>

{#if problem}
	<p class="text-muted-foreground">This text {problem}. It stays as it is.</p>
{:else}
	<div class="flex flex-col">
		{#if !readonly && shown.length > 0}
			<!-- The cursor stays in the text: on the page of the site it would not come back. -->
			<div
				role="toolbar"
				tabindex="-1"
				onmousedown={(event) => event.preventDefault()}
				aria-label="Formatting of {field.label}"
				class="flex flex-wrap gap-0.5 border border-b-0 border-input bg-secondary p-1"
			>
				{#each shown as tool (tool.label)}
					{const Icon = $derived(tool.icon)}
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label={tool.label}
						title={tool.label}
						aria-pressed={isOn(tool)}
						class="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
						disabled={!editor}
						onclick={() => editor && tool.run(editor)}
					>
						<Icon aria-hidden="true" />
					</Button>
				{/each}
			</div>
		{/if}
		{#if href !== undefined}
			<div class="border border-b-0 border-input bg-secondary p-2">
				<div class="flex gap-2">
					<Input
						id="{control.id}-href"
						aria-label="Address of the link"
						aria-invalid={linkError ? true : undefined}
						aria-describedby={linkError ? `${control.id}-href-error` : undefined}
						bind:value={href}
						placeholder="https://"
						autocomplete="off"
						spellcheck={false}
						onkeydown={(event) => {
							if (event.key === 'Enter') applyLink();
							else if (event.key === 'Escape') closeLink();
							else return;
							event.preventDefault();
							event.stopPropagation();
						}}
					/>
					<Button variant="outline" onclick={applyLink}>Apply</Button>
					<Button variant="ghost" onclick={closeLink}>Cancel</Button>
				</div>
				{#if linkError}
					<p id="{control.id}-href-error" class="mt-1 text-danger-text">{linkError}</p>
				{/if}
			</div>
		{/if}
		{#if image && editor}
			<RichTextImage
				id="{control.id}-image"
				{image}
				file={image && library.files[image.asset]}
				locale={library.locale}
				originLocale={library.originLocale}
				{readonly}
				onset={(name, text) => setInImage({ [name]: text })}
				onchange={library.seesLibrary && features.split(',').includes('image')
					? () => (choosing = true)
					: undefined}
				onremove={() => editor?.chain().focus().deleteSelection().run()}
				onleave={() => editor?.commands.focus()}
			/>
		{/if}
		{#if !mount}
			<div
				bind:this={place}
				class="[&_a]:text-primary-text [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_code]:font-mono [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:text-base [&_h4]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:bg-secondary [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-xs [&_pre]:whitespace-pre-wrap [&_ul]:list-disc [&_ul]:pl-6 [&_figcaption]:text-xs [&_figcaption]:text-muted-foreground [&_.ProseMirror>*+*]:mt-3"
			></div>
		{/if}
	</div>
{/if}

{#if choosing}
	<!-- Escape closes the dialog, and not what is around the editor. -->
	<div class="contents" role="presentation" onkeydown={(event) => event.stopPropagation()}>
		<ChooseAssets
			bind:open={choosing}
			field={{
				handle: field.handle,
				label: field.label,
				type: 'assets',
				container: ANY_CONTAINER,
				folder: '',
				types: (Object.keys(assetTypes) as AssetType[]).filter(isImage),
				max: 1,
				required: false,
				localizable: true,
			}}
			title="Choose image"
			chosen={image ? [image.asset] : []}
			files={library.files}
			onchoose={(rows, [asset]) => {
				library.onfiles(rows);
				if (asset) insertImage(asset);
			}}
		/>
	</div>
{/if}
