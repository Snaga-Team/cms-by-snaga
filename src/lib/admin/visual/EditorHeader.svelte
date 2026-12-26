<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';
	import type { EditorView } from './editor-view.svelte.ts';
	import type { SharedStyles } from '../styles/shared-styles.svelte.ts';
	import type { PageForm } from '../templates/template-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import HomeLink from '../ui/HomeLink.svelte';
	import SyncStatus from './SyncStatus.svelte';
	import UndoRedo from './UndoRedo.svelte';
	import ViewportBar from './ViewportBar.svelte';
	import ViewSwitch from './ViewSwitch.svelte';

	/** The top bar of an editor. Each kind decides what gives way first on a narrow screen. */
	interface Props {
		frame: EditorView;
		form: PageForm;
		shared: SharedStyles;
		back: { href: string; label: string };
		mayEdit: boolean;
		/** What is open, after the logo. */
		crumbs: Snippet;
		/** The actions of this kind of editor, at the end. */
		children: Snippet;
		class?: ClassValue;
		homeClass: ClassValue;
		chevronClass: ClassValue;
		crumbsClass: ClassValue;
	}
	let {
		frame,
		form,
		shared,
		back,
		mayEdit,
		crumbs,
		children,
		class: className,
		homeClass,
		chevronClass,
		crumbsClass,
	}: Props = $props();
</script>

<header
	class={[
		'flex items-center gap-3 border-b bg-background px-5 whitespace-nowrap max-sm:gap-1.5 max-sm:px-3',
		className,
	]}
>
	<Button variant="ghost" size="icon" href={back.href} aria-label={back.label}>
		<ArrowLeft aria-hidden="true" />
	</Button>
	<div class="h-5 w-px bg-border max-sm:hidden"></div>
	<HomeLink class={homeClass} />
	<ChevronRight class={['size-4 text-muted-foreground', chevronClass]} aria-hidden="true" />
	<p class={['truncate font-medium', crumbsClass]}>{@render crumbs()}</p>

	{#if mayEdit && !frame.previewing && !frame.menu.opened}
		<UndoRedo {form} />
	{/if}
	{#if frame.previewing}
		<Button variant="outline" class="ml-auto" onclick={frame.leavePreview}>
			Return to editor
			<kbd class="bg-muted px-1 font-mono text-xs text-muted-foreground max-sm:hidden">Esc</kbd>
		</Button>
	{:else}
		<ViewSwitch {frame} />
		{#if frame.isVisual}<ViewportBar view={frame.canvas} {shared} />{/if}
	{/if}
	<SyncStatus status={form.status} />
	{@render children()}
</header>
