import type { Asset, Container } from './asset-schemas.ts';

export interface AssetRow extends Omit<Asset, 'author' | 'changed' | 'changedBy'> {
	/** Address of its previews. The same as `hash` while nobody edited the picture. */
	look: string;
}

export interface AssetList {
	containers: Container[];
	/** Undefined while the site has no containers. */
	container: Container | undefined;
	/** Paths of all folders of the container, parents first. */
	folders: string[];
	rows: AssetRow[];
	/** The file named in the request, also when it is on another page. */
	selected: AssetRow | undefined;
	total: number;
	/** Files in the container. */
	all: number;
	/** Pictures in the container without alt in the origin locale. */
	missingAlt: number;
	/** The origin locale comes first. */
	locales: string[];
	page: number;
	pages: number;
	mayManage: boolean;
	/** Where a new container can be. Empty for a person who may not make one. */
	disks: DiskRow[];
}

export interface DiskRow {
	handle: string;
	title: string;
	driver: 'local' | 's3';
}
