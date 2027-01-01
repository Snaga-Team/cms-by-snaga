import { Node } from '@tiptap/core';
import { assetIdPattern, isImage } from '../../asset-types.ts';
import { imageOf, type RichTextNode } from '../../rich-text.ts';
import type { AssetRow } from '../../server/assets/assets-types.ts';

interface Options {
	/** Undefined for a file that is gone from the library. */
	fileOf: (id: string) => AssetRow | undefined;
	/** The text is written on the page, where the styles of the site apply. */
	isOnPage: boolean;
	/** Draws the pictures on the screen again. */
	drawn: Set<() => void>;
}

/** An attribute that is only there when it has a text. */
const text = (name: string) => ({
	default: null,
	parseHTML: (element: HTMLElement) => element.getAttribute(name) || null,
	renderHTML: ({ [name.replace('data-', '')]: value }: Record<string, unknown>) =>
		value ? { [name]: value } : {},
});

/** A picture from Assets between the paragraphs. A picture pasted from elsewhere is left out. */
export const imageNode = ({ fileOf, isOnPage, drawn }: Options) =>
	Node.create({
		name: 'image',
		group: 'block',
		atom: true,
		draggable: true,
		addAttributes: () => ({
			asset: text('data-asset'),
			alt: text('alt'),
			caption: text('data-caption'),
		}),
		parseHTML: () => [
			{
				tag: 'img[data-asset]',
				getAttrs: (element) => assetIdPattern.test(element.dataset.asset ?? '') && null,
			},
		],
		renderHTML: ({ HTMLAttributes }) => ['img', HTMLAttributes],
		addNodeView:
			() =>
			({ node }) => {
				let shown = node;
				const dom = document.createElement('figure');
				const draw = () => {
					const image = imageOf(shown.toJSON() as RichTextNode);
					const file = image && fileOf(image.asset);
					const picture = document.createElement(file ? 'img' : 'p');
					if (picture instanceof HTMLImageElement && file && isImage(file.type)) {
						picture.src = `/admin/api/assets/previews/${file.look}/web`;
						picture.alt = image.alt || file.name;
						picture.draggable = false;
						picture.style.maxWidth = '100%';
						picture.style.height = 'auto';
						if (!isOnPage) picture.style.maxHeight = '20rem';
					} else picture.textContent = 'Missing file. The site leaves this image out.';
					const caption = document.createElement('figcaption');
					caption.textContent = image?.caption ?? '';
					dom.replaceChildren(picture, ...(image?.caption ? [caption] : []));
				};
				draw();
				drawn.add(draw);
				return {
					dom,
					update: (next) => {
						if (next.type !== shown.type) return false;
						const isSame = next.eq(shown);
						shown = next;
						if (!isSame) draw();
						return true;
					},
					selectNode: () => (dom.style.outline = '2px solid'),
					deselectNode: () => (dom.style.outline = ''),
					ignoreMutation: () => true,
					destroy: () => drawn.delete(draw),
				};
			},
	});
