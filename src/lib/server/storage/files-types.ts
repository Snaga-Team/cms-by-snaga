export interface StoredFile<T> {
	data: T;
	/** Hash of the file contents. Any edit, including one made outside the CMS, changes it. */
	version: string;
	/** Time of the last write. Git sets it on checkout, so it is only good for showing. */
	modified: number;
}
