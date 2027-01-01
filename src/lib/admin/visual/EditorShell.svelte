<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import type { EditorView } from './editor-view.svelte.ts';
	import type { SharedStyles } from '../styles/shared-styles.svelte.ts';
	import type { Sources } from '../templates/sources.svelte.ts';
	import type { Structure } from './structure.svelte.ts';
	import type { PageForm } from '../templates/template-form.svelte.ts';
	import Canvas from './Canvas.svelte';
	import CanvasMenu from './CanvasMenu.svelte';
	import InspectorPane from './InspectorPane.svelte';
	import VisualTools from './VisualTools.svelte';

	/**
	 * The frame of an editor of a page: the top bar, Form, Split and Visual, the canvas and the
	 * inspector. A kind of editor gives it only what is its own. Dialogs stay with that kind.
	 */
	interface Props
		extends
			Pick<ComponentProps<typeof Canvas>, 'target' | 'caption' | 'ongaze' | 'onretry'>,
			Pick<
				ComponentProps<typeof InspectorPane>,
				'thing' | 'seesLibrary' | 'originLocale' | 'mayCreateTerms'
			>,
			Pick<ComponentProps<typeof VisualTools>, 'footer'> {
		frame: EditorView;
		form: PageForm;
		structure: Structure;
		shared: SharedStyles;
		sources: Sources;
		/** What is edited, as the layers and the canvas call it. */
		name: string;
		/** The title of the screen. */
		heading: string;
		/** May add and arrange elements on the canvas and in the inspector. */
		mayDesign: boolean;
		/** The column with the layers stands next to the canvas. */
		hasTools?: boolean;
		/** An `EditorHeader`. */
		header: Snippet;
		/** Next to the heading in Form and Split. */
		badges: Snippet;
		/** Under the heading there. */
		fields: Snippet;
		/** The column beside them. */
		aside: Snippet;
		inspectorTitle: string;
		inspectorAlerts: Snippet;
		inspectorSettings: Snippet;
		/** Stands where the inspector is, while it is open. */
		panel?: Snippet | undefined;
		/** Over the whole canvas and fields. */
		overlay?: Snippet;
		main?: HTMLAttributes<HTMLElement>;
	}
	let {
		frame,
		form,
		structure,
		shared,
		sources,
		name,
		heading,
		mayDesign,
		hasTools = true,
		header,
		badges,
		fields,
		aside,
		inspectorTitle,
		inspectorAlerts,
		inspectorSettings,
		panel,
		overlay,
		main = {},
		footer,
		target,
		caption,
		ongaze,
		onretry,
		thing,
		seesLibrary,
		originLocale,
		mayCreateTerms,
	}: Props = $props();

	const { menu, canvas } = $derived(frame);
	const { isSplit, isVisual, seesPage, previewing, selected } = $derived(frame);
	$effect.pre(() => {
		form.onCanvas = isVisual;
	});

	let site = $state<Canvas>();
	/** Brings that height of the page to the middle. */
	export const look = (centre: number) => site?.look(centre);
</script>

<!-- First, because the editor of a text has its own Undo. -->
<svelte:window
	onkeydowncapture={(event) => !menu.opened && form.onkeydown(event)}
	onkeydown={(event) => {
		if (event.key === 'Escape' && previewing && !frame.menuOpen && !event.defaultPrevented) {
			void frame.leavePreview();
		}
	}}
/>

<div class="grid h-(--screen) grid-rows-[4rem_minmax(0,1fr)] bg-page">
	{@render header()}

	<main
		{...main}
		class={[
			'relative',
			main.class,
			isVisual ? 'flex' : 'grid',
			isSplit && 'grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
		]}
	>
		{#if isVisual}
			<h1 class="sr-only">{heading}</h1>
			{#if menu.opened}
				<CanvasMenu {menu} inert={previewing} onclose={() => void frame.closeMenu()} />
			{:else if hasTools}
				<VisualTools
					{form}
					view={canvas}
					{shared}
					{structure}
					title={name}
					inert={previewing}
					{selected}
					onselect={frame.choose}
					{footer}
				/>
			{/if}
		{:else}
			<div class="overflow-y-auto p-6 max-sm:p-3" inert={previewing}>
				<div class="mx-auto flex max-w-336 flex-wrap items-start justify-center gap-6">
					<div class="min-w-0 flex-[1_1_40rem] bg-card p-8 text-card-foreground max-sm:p-4">
						<div class="mb-8 flex flex-wrap items-center justify-between gap-4">
							<h1 class="min-w-0 text-2xl font-semibold wrap-anywhere">{heading}</h1>
							{@render badges()}
						</div>
						{@render fields()}
					</div>
					<aside class={['flex flex-col gap-6', isSplit ? 'w-full' : 'w-80 max-sm:w-full']}>
						{@render aside()}
					</aside>
				</div>
			</div>
		{/if}
		{#if seesPage}
			<Canvas
				bind:this={site}
				{ongaze}
				class={previewing
					? 'absolute inset-0 z-10'
					: isVisual
						? 'h-full flex-1'
						: 'relative my-6 mr-6'}
				{form}
				view={canvas}
				{structure}
				{originLocale}
				title={name}
				{caption}
				{isVisual}
				{previewing}
				{mayDesign}
				{seesLibrary}
				{target}
				{thing}
				{selected}
				inside={menu.opened && menu.title}
				onselect={(path) => {
					// The page waits while its menu is edited.
					if (menu.opened) return;
					if (isVisual) frame.choose(path);
					else void form.focusField(path);
				}}
				onkey={({ key, code, ctrl: ctrlKey, meta: metaKey, shift: shiftKey }) => {
					const event = new KeyboardEvent('keydown', { key, code, ctrlKey, metaKey, shiftKey });
					if (previewing) void frame.leavePreview();
					else if (menu.opened) window.dispatchEvent(event);
					else form.onkeydown(event);
				}}
				{onretry}
				onform={() => frame.setView('form')}
			/>
		{/if}
		{#if isVisual && panel}
			{@render panel()}
		{:else if isVisual}
			<InspectorPane
				view={canvas}
				inert={previewing || !!menu.opened}
				{form}
				{structure}
				{shared}
				{sources}
				{thing}
				title={inspectorTitle}
				{selected}
				{mayDesign}
				{seesLibrary}
				{originLocale}
				{mayCreateTerms}
				onselect={frame.choose}
				alerts={inspectorAlerts}
				settings={inspectorSettings}
			/>
		{/if}
		{@render overlay?.()}
	</main>
</div>
