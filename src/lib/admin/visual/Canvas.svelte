<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Lock from '@lucide/svelte/icons/lock';
	import { untrack, type ComponentProps } from 'svelte';
	import { bindingsOf } from '../../bindings.ts';
	import { elementsIn, own, PAGE_BODY } from '../../composition.ts';
	import { isEmpty } from '../../is-empty.ts';
	import type { FromPage, Gaze, PageKey } from '../../preview/messages.ts';
	import type { CanvasView } from './canvas-view.svelte.ts';
	import { PageDrag } from './canvas-drag.svelte.ts';
	import { showZoom, WIDTHS } from './canvas.ts';
	import { PageWriting } from './canvas-writing.svelte.ts';
	import { editorsOf, elementOf, nodesOf, translationOf } from './elements.ts';
	import { presenceHere } from './presence.svelte.ts';
	import { framedBy } from './presence.ts';
	import type { PageForm } from '../templates/template-form.svelte.ts';
	import type { Structure } from './structure.svelte.ts';
	import ChooseAssets from '../assets/ChooseAssets.svelte';
	import Caption from '../ui/Caption.svelte';
	import DragEdge from '../ui/DragEdge.svelte';
	import CanvasDrop from './CanvasDrop.svelte';
	import CanvasFrames from './CanvasFrames.svelte';
	import PageTextEditor from './PageTextEditor.svelte';
	import RemoteMarks from './RemoteMarks.svelte';
	import SitePreview from './SitePreview.svelte';

	/**
	 * The page of the site in every view of the editor. It stays the same one when the view changes,
	 * so it is not loaded again. In Visual it can be resized, and its elements are chosen and edited.
	 */
	interface Props extends Pick<
		ComponentProps<typeof SitePreview>,
		'target' | 'thing' | 'onretry' | 'onform' | 'class'
	> {
		form: PageForm;
		view: CanvasView;
		structure: Structure;
		title: string;
		/** What the canvas shows. The size of the site when undefined. */
		caption?: string | undefined;
		isVisual: boolean;
		/** The site works as for a visitor. */
		previewing: boolean;
		mayDesign: boolean;
		/** The person can choose files from the library. */
		seesLibrary: boolean;
		originLocale: string;
		selected: string | undefined;
		/** What is open inside the chosen element, such as a menu. The elements stay in place then. */
		inside?: string | undefined;
		onselect: (path: string | undefined) => void;
		/** What the page does not use itself. */
		onkey: (key: PageKey) => void;
		/** Where the person looks and points, and how wide the site is for them. */
		ongaze?: (width: number, gaze: Gaze) => void;
	}
	let {
		form,
		view,
		structure,
		title,
		caption,
		isVisual,
		previewing,
		mayDesign,
		seesLibrary,
		originLocale,
		selected,
		inside,
		onselect,
		onkey,
		ongaze,
		class: className,
		...rest
	}: Props = $props();

	let site: SitePreview;
	let stage: HTMLElement;
	let stageWidth = $state(0);
	let stageHeight = $state(0);
	const isCanvas = $derived(isVisual && !previewing);
	const mayArrange = $derived(mayDesign && inside === undefined);
	const scale = $derived(view.scale);
	const size = $derived({ width: view.width, height: stageHeight / scale, scale });
	$effect.pre(() => {
		// The gutters, where the edges are.
		if (isCanvas) view.available = Math.max(0, stageWidth - 64);
	});

	$effect(() => {
		view.document = () => site.document();
		return () => (view.document = () => undefined);
	});
	$effect(() => {
		void view.shown;
		site.tell({ type: 'force', forced: isCanvas ? view.forced : undefined });
	});

	/** What the overlay says about each element of the page. */
	const translations = $derived(
		isCanvas && view.overlay
			? new Map([...form.translated.keys()].map((path) => [path, translationOf(form, path)!]))
			: new Map<string, NonNullable<ReturnType<typeof translationOf>>>(),
	);
	// ——— Pictures ———

	/** Images that wait for their picture, with the field that takes it. */
	const pictures = $derived(
		new Map(
			isCanvas && seesLibrary && form.mayEdit
				? editorsOf(form)
						.filter((editor) => !form.isLocked(editor))
						.flatMap((editor) =>
							elementsIn(nodesOf(form, editor)).flatMap(({ node }) => {
								const field = own(editor.components, node.component)?.fields[0];
								if (node.component !== 'image' || field?.type !== 'assets') return [];
								if (!isEmpty(node.props?.image) || bindingsOf(node).image) return [];
								const path = `${editor.handle}.${node.id}`;
								return form.isOriginOnly(`${path}.image`) ? [] : [[path, field] as const];
							}),
						)
				: [],
		),
	);
	let choosing = $state<string>();
	const pictureField = $derived(choosing === undefined ? undefined : pictures.get(choosing));

	// ——— Other people ———

	const presence = presenceHere();
	let pageWidth = $state(0);
	const frameOf = (path: string) =>
		framedBy(path, (handle) => form.fieldAt(handle)?.type === 'visual_editor');
	const remotePaths = $derived.by(() => {
		if (!presence || previewing) return [];
		const chosen = presence.chosen.flatMap(({ spot }) => frameOf(spot) ?? []);
		if (!presence.settings.cursors) return chosen;
		const pointed = presence.people.flatMap(
			({ client, locale }) =>
				(locale === form.locale ? presence.gazes.get(client)?.pointer?.path : undefined) ?? [],
		);
		return [...chosen, ...pointed];
	});
	export const look = (centre: number) => site.tell({ type: 'look', centre });

	const markedPaths = $derived(
		JSON.stringify([...new Set([...translations.keys(), ...pictures.keys(), ...remotePaths])]),
	);
	$effect(() => {
		void view.shown;
		site.tell({ type: 'mark', paths: JSON.parse(markedPaths) as string[] });
	});

	const chosen = $derived(isVisual ? elementOf(form, selected) : undefined);
	/** Also the list whose Empty slot has the chosen element: it could not be seen otherwise. */
	const emptied = $derived([...structure.emptied, ...(chosen?.emptyOf ? [chosen.emptyOf] : [])]);
	const label = $derived(
		chosen?.label ?? (selected && form.labelOf(form.fieldAt(selected)?.handle ?? selected)),
	);

	// ——— Text on the page and dragging over it ———

	const writing = new PageWriting({
		get form() {
			return form;
		},
		get isCanvas() {
			return isCanvas;
		},
		get chosen() {
			return chosen?.path ?? selected;
		},
		tell: (message) => site.tell(message),
		find: (selector) => site.find(selector),
	});
	const drag = new PageDrag({
		get structure() {
			return structure;
		},
		get scale() {
			return scale;
		},
		tell: (message) => site.tell(message),
	});
	function onevent(message: FromPage) {
		if (message.type === 'gaze') {
			pageWidth = message.width;
			ongaze?.(message.width, message.gaze);
		} else if (message.type === 'open') {
			if (isCanvas) writing.open(message.path, message.text);
		} else if (message.type === 'over') drag.over(message.levels);
		else if (message.type === 'zoom') zoomBy(message.delta);
		else {
			writing.onevent(message);
			if (message.type === 'writing' && message.ok) structure.typing = undefined;
		}
	}
	$effect(() => {
		void view.shown;
		const path = structure.typing;
		if (path === undefined) return;
		const isHere = isCanvas && selected === path;
		untrack(() => {
			const active = document.activeElement;
			// The person has gone on to something else.
			if (!isHere || !(active === document.body || active?.closest('[data-layers]'))) {
				structure.typing = undefined;
			} else writing.begin(path);
		});
	});

	// ——— Keys, zoom and moving around ———

	const zoomBy = (delta: number) => view.zoomTo(scale * Math.exp(-delta / 400));
	let isPanning = $state(false);
	let grabbed: { x: number; y: number } | undefined;

	/** True when the canvas has used the key. */
	function press(pressed: PageKey, isUp: boolean): boolean {
		const { key, ctrl, meta } = pressed;
		if (!isCanvas) return false;
		if (!isUp && mayArrange && structure.press(pressed, chosen?.path)) return true;
		if (ctrl || meta) return false;
		if (key === ' ') {
			isPanning = !isUp;
			return true;
		}
		if (isUp || !(key === 'Enter' || key === 'Escape')) return false;
		if (key === 'Escape') onselect(mayDesign ? chosen?.parents.at(-1)?.path : undefined);
		else if (chosen) {
			const isPage = chosen.node.component === PAGE_BODY;
			const [inside] = !mayDesign
				? []
				: isPage
					? nodesOf(form, chosen.field).filter(({ component }) => component !== PAGE_BODY)
					: Object.values(chosen.node.slots ?? {}).flat();
			if (isPage && !inside) return true;
			if (inside) onselect(`${chosen.field.handle}.${inside.id}`);
			else writing.open(chosen.path, '');
		} else if (selected) writing.open(selected, '');
		return true;
	}
	function onwindowkey(event: KeyboardEvent) {
		// Any control has its own use for these keys.
		if (event.target !== document.body && event.target !== stage) return;
		if (event.defaultPrevented) return;
		const { key, code, ctrlKey: ctrl, metaKey: meta, shiftKey: shift } = event;
		if (press({ key, code, ctrl, meta, shift }, event.type === 'keyup')) event.preventDefault();
	}
	$effect(() => {
		if (!isCanvas) return;
		// Otherwise the browser zooms the whole editor.
		const onwheel = (event: WheelEvent) => {
			if (!event.ctrlKey && !event.metaKey) return;
			event.preventDefault();
			zoomBy(event.deltaY);
		};
		stage.addEventListener('wheel', onwheel, { passive: false });
		return () => stage.removeEventListener('wheel', onwheel);
	});
</script>

<svelte:window
	onkeydown={onwindowkey}
	onkeyup={onwindowkey}
	onblur={() => {
		// The page itself takes the focus too, and it reports the key when it is released there.
		if (document.activeElement?.tagName !== 'IFRAME') isPanning = false;
	}}
/>

{#snippet frames(places: Extract<FromPage, { type: 'view' }>)}
	{const box = $derived(places.selected[0])}
	{const place = $derived(writing.place)}
	<CanvasFrames
		{places}
		{translations}
		{pictures}
		{onselect}
		onpicture={(path) => {
			onselect(path);
			choosing = path;
		}}
		{chosen}
		{selected}
		{label}
		{structure}
		{scale}
		{isCanvas}
		{mayArrange}
		isWriting={!!place}
		hasEditor={!!place?.mount}
	/>
	{#if place?.mount && box && place.field.type === 'rich_text'}
		<PageTextEditor
			{form}
			{place}
			mount={place.mount}
			{box}
			{scale}
			{stageHeight}
			{seesLibrary}
			{originLocale}
			onclose={writing.close}
		/>
	{/if}
{/snippet}

{#snippet others({ marked }: Extract<FromPage, { type: 'view' }>)}
	{#if presence && presence.people.length > 0}
		<RemoteMarks
			{presence}
			places={marked}
			{frameOf}
			locale={form.locale}
			width={pageWidth}
			scale={isCanvas ? scale : 1}
		/>
	{/if}
{/snippet}

<div
	class={[
		isCanvas && 'grid grid-rows-[3.25rem_minmax(0,1fr)_3.5rem]',
		'min-w-0 overflow-hidden',
		className,
	]}
>
	{#if isCanvas}
		<Caption as="div" class="flex items-center justify-between gap-4 px-8">
			{#if mayDesign}
				<p class="truncate">
					{caption ?? `${view.breakpoint.label} / ${view.width} × ${Math.round(size.height)}`}
				</p>
			{:else}
				<p>Content only / Select text or images</p>
			{/if}
			<p>{showZoom(scale)}</p>
		</Caption>
	{/if}
	<!-- Only what has scrolled sideways needs the keyboard, and a browser gives it that itself. -->
	<div
		bind:this={stage}
		bind:clientWidth={stageWidth}
		bind:clientHeight={stageHeight}
		class={isCanvas ? 'overflow-x-auto overflow-y-hidden px-8' : 'h-full'}
	>
		<div
			class="relative mx-auto h-full"
			style:width={isCanvas ? `${view.width * scale}px` : undefined}
		>
			<SitePreview
				bind:this={site}
				{...rest}
				class="relative size-full"
				interactive={previewing}
				{selected}
				{label}
				{onselect}
				onkey={(key, isUp) => {
					if (!press(key, isUp) && !isUp) onkey(key);
				}}
				pick={isVisual ? (mayDesign ? 'outer' : 'inner') : undefined}
				size={isCanvas ? size : undefined}
				theme={isVisual ? view.theme : undefined}
				hidden={isVisual ? [...structure.hidden] : []}
				emptied={isVisual ? emptied : undefined}
				overlay={isVisual ? frames : undefined}
				{others}
				{onevent}
				onshow={() => view.shown++}
			/>
			{#if isCanvas}
				{#each [['Left edge of the site', '-left-3', -2], ['Right edge of the site', '-right-3', 2]] as const as [name, side, ratio] (name)}
					<DragEdge
						label={name}
						value={view.width}
						range={WIDTHS}
						ratio={ratio / scale}
						onvalue={view.resize}
						onhold={view.hold}
						class={[
							'absolute top-1/2 h-16 -translate-y-1/2 bg-input hover:bg-brand-secondary',
							side,
						]}
					/>
				{/each}
			{/if}
			{#if structure.drag && isCanvas}
				<CanvasDrop {structure} {drag} {scale} />
			{/if}
			{#if isPanning && isCanvas}
				<div
					class="absolute inset-0 cursor-grab touch-none active:cursor-grabbing"
					role="presentation"
					onpointerdown={(event) => {
						// The focus stays where the key is held.
						event.preventDefault();
						grabbed = { x: event.clientX, y: event.clientY };
						event.currentTarget.setPointerCapture(event.pointerId);
					}}
					onpointermove={({ clientX, clientY }) => {
						if (!grabbed) return;
						stage.scrollLeft -= clientX - grabbed.x;
						site.tell({ type: 'scroll', by: (grabbed.y - clientY) / scale });
						grabbed = { x: clientX, y: clientY };
					}}
					onlostpointercapture={() => (grabbed = undefined)}
				></div>
			{/if}
		</div>
	</div>
	{#if isCanvas}
		{#if mayDesign}
			<nav aria-label="Selected element" class="min-w-0 overflow-x-auto px-8">
				<ol class="flex h-full items-center gap-2 font-semibold whitespace-nowrap">
					{#each [{ path: undefined, label: title }, ...(chosen ? [...chosen.parents, chosen] : [])] as { path, label }, index (path ?? '')}
						{const isLast = $derived(path === chosen?.path)}
						<li class="flex items-center gap-2">
							{#if index > 0}
								<ChevronRight class="size-4 text-muted-foreground" aria-hidden="true" />
							{/if}
							<button
								type="button"
								class={[
									'max-w-60 cursor-pointer truncate',
									isLast ? 'text-brand-secondary' : 'text-muted-foreground hover:text-foreground',
								]}
								aria-current={isLast ? 'true' : undefined}
								onclick={() => onselect(path)}
							>
								{label}
							</button>
						</li>
					{/each}
					{#if inside}
						<li class="flex items-center gap-2 text-brand-secondary">
							<ChevronRight class="size-4 text-muted-foreground" aria-hidden="true" />
							{inside}
						</li>
					{/if}
				</ol>
			</nav>
		{:else}
			<p class="flex items-center gap-2 px-8 text-muted-foreground">
				<Lock class="size-4 shrink-0" aria-hidden="true" />
				Structure and styles need another role.
			</p>
		{/if}
	{/if}
</div>

{#if choosing && pictureField}
	<ChooseAssets
		bind:open={() => true, (open) => !open && (choosing = undefined)}
		field={pictureField}
		title="Choose image"
		chosen={[]}
		files={form.files}
		onchoose={(rows, [asset]) => {
			form.learnFiles(rows);
			if (asset) form.set(`${choosing}.image`, [{ asset }]);
			choosing = undefined;
		}}
	/>
{/if}
