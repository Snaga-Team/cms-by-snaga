/** Search over the whole admin. The header opens it, and so does the shortcut on any screen. */
export const palette = $state({ open: false });

export const isMac = () => /^(Mac|iPhone|iPad)/.test(navigator.platform);
