import type { PlaceCrop } from '../../image-edit.ts';
import type { AssetRow } from '../assets/assets-types.ts';
import type { SeoSource } from './seo-types.ts';

/** The picture of a card with the part that it shows. */
export interface PictureView {
	file: AssetRow;
	crop?: PlaceCrop;
	source: 'page' | SeoSource;
}
