import { Node } from '@tiptap/core';

/**
 * A block of the old site that did not move. It stays in the text until the import removes it:
 * the editor keeps it, so that saving does not drop it, and it cannot be typed into.
 */
export const stubNode = () =>
	Node.create({
		name: 'stub',
		group: 'block',
		atom: true,
		selectable: true,
		addAttributes: () => ({
			name: {
				default: '',
				parseHTML: (element: HTMLElement) => element.dataset.name ?? '',
				renderHTML: ({ name }: { name: string }) => ({ 'data-name': name }),
			},
			source: {
				default: '',
				parseHTML: (element: HTMLElement) => element.dataset.source ?? '',
				renderHTML: ({ source }: { source: string }) => ({ 'data-source': source }),
			},
		}),
		parseHTML: () => [{ tag: 'div[data-stub]' }],
		renderHTML: ({ HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-stub': '' }],
		addNodeView:
			() =>
			({ node }) => {
				const dom = document.createElement('div');
				dom.className = 'border border-dashed bg-muted p-3';
				const name = document.createElement('p');
				name.className = 'font-semibold';
				name.textContent = `Not transferred: ${node.attrs.name}`;
				const help = document.createElement('p');
				help.className = 'text-muted-foreground';
				help.textContent =
					'This block of the old site has no match here. Delete it to publish the entry, or remove all such blocks in the import report.';
				dom.append(name, help);
				return {
					dom,
					selectNode: () => dom.classList.add('outline-2'),
					deselectNode: () => dom.classList.remove('outline-2'),
					ignoreMutation: () => true,
				};
			},
	});
