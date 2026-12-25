import type { Component } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';

export type Loader = () => Promise<{ default: Component<any> }>;

/** Screens that are already here: they are shown at once, without a moment of waiting. */
export const loaded = new SvelteMap<Loader, Awaited<ReturnType<Loader>>['default']>();
