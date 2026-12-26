/**
 * Whether the page is in the editor and a click on it chooses an element. Components of the site get
 * it as the prop `editing`. Always false on the server, for visitors, and while links work.
 * `emptied`: paths of Collection Lists that show their Empty slot although they have entries.
 */
export const canvas = $state<{ editing: boolean; emptied: string[] }>({
	editing: false,
	emptied: [],
});
