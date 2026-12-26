/**
 * Whether the page is in the editor and a click on it chooses an element. Components of the site get
 * it as the prop `editing`. Always false on the server, for visitors, and while links work.
 */
export const canvas = $state({ editing: false });
