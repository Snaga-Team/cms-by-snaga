import { slugify } from '../slug.ts';

/** `Product types` becomes `product_types`. */
export const handleFrom = (title: string) =>
	slugify(title)
		.replaceAll('-', '_')
		.replace(/[^a-z0-9_]/g, '');
