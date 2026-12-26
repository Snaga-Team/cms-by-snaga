/** Shared by Dialog and AlertDialog. */
export const overlayClass = 'fixed inset-0 z-40 bg-overlay';
export const panelClass =
	'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-1/2 flex-col border bg-popover text-popover-foreground outline-none';
/** For a dialog that has its place on the screen. */
export const insideClass =
	'pointer-events-auto relative flex max-h-[calc(100dvh-8rem)] w-full flex-col border bg-popover text-popover-foreground outline-none';
