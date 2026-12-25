export interface DeletedRow {
	key: string;
	title: string;
	address: string | undefined;
	category: string | undefined;
	by: string;
	deleted: string;
	expires: string;
	/** The person can restore the entry or delete it for good. */
	mayRestore: boolean;
}

export interface DeletedList {
	title: string;
	hasAddresses: boolean;
	hasCategories: boolean;
	rows: DeletedRow[];
}
