<script lang="ts">
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import Plus from '@lucide/svelte/icons/plus';
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import type { DashboardView } from '../../server/dashboard/dashboard-types.ts';
	import {
		newWidget,
		widgets,
		type SetupStep,
		type Widget,
		type WidgetType,
	} from '../../widgets.ts';
	import { api, type ApiResult } from '../api.ts';
	import { isDemo } from '../demo.ts';
	import { isSameLayout, moveByKey, moveTo } from './dashboard-layout.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Caption, { captionClass } from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import Empty from '../ui/Empty.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import DashboardSetup from './DashboardSetup.svelte';
	import DashboardWidget from './DashboardWidget.svelte';
	import WidgetLibrary from './WidgetLibrary.svelte';
	import WidgetSettings from './WidgetSettings.svelte';

	let result = $state.raw<ApiResult<DashboardView>>();
	let view = $state.raw<DashboardView>();
	async function load() {
		result = undefined;
		result = await api('GET', 'dashboard');
		if (result.ok) view = result.data;
	}
	void load();

	/** Undefined: the layout is only looked at. */
	let draft = $state.raw<Widget[]>();
	const editing = $derived(draft !== undefined);
	const layout = $derived(draft ?? view?.layout ?? []);
	const dirty = $derived(draft !== undefined && !isSameLayout(draft, view?.layout ?? []));
	let busy = $state(false);
	let discarding = $state(false);
	let settings = $state<WidgetSettings>();
	/** For screen readers. */
	let said = $state('');

	const focus = async (selector: string) => {
		await tick();
		document.querySelector<HTMLElement>(selector)?.focus();
	};
	const focusHandle = (type: WidgetType | undefined) =>
		focus(type ? `[data-handle="${type}"]` : '#library-search');

	function edit() {
		draft = [...layout];
		said = '';
		void focusHandle(draft[0]?.type);
	}
	function leave() {
		stop();
		draft = undefined;
		void focus('#edit-layout');
	}
	const cancel = () => (dirty ? (discarding = true) : leave());

	async function save() {
		if (!draft) return;
		if (!dirty) return leave();
		busy = true;
		const saved = await api('PUT', 'dashboard', { layout: draft });
		busy = false;
		if (!saved.ok) {
			toast.error('The layout was not saved', { description: saved.message });
			return;
		}
		view = saved.data;
		leave();
		toast.success('Layout saved');
	}

	function sayPlace(type: WidgetType) {
		const place = layout.findIndex((widget) => widget.type === type) + 1;
		said = `${widgets[type].title}, place ${place} of ${layout.length}`;
	}
	function onkey(event: KeyboardEvent, type: WidgetType) {
		if (!draft || held) return;
		const next = moveByKey(draft, type, event.key);
		if (!next) return;
		event.preventDefault();
		draft = next;
		sayPlace(type);
		// The browser drops the focus of an element that moves in the page.
		void focusHandle(type).then(() =>
			document.querySelector(`[data-widget="${type}"]`)?.scrollIntoView({ block: 'nearest' }),
		);
	}
	function add(type: WidgetType) {
		draft = [...layout, newWidget(type)];
		said = `${widgets[type].title} added`;
		void focusHandle(type);
	}
	function remove(type: WidgetType) {
		const index = layout.findIndex((widget) => widget.type === type);
		draft = layout.filter((widget) => widget.type !== type);
		said = `${widgets[type].title} removed`;
		void focusHandle((draft[index] ?? draft.at(-1))?.type);
	}

	/** The widget under the mouse. Its place in the grid stays free for it. */
	let held = $state<{
		type: WidgetType;
		before: Widget[];
		x: number;
		y: number;
		dx: number;
		dy: number;
		width: number;
		height: number;
	}>();
	/** Otherwise widgets of different sizes would change places without an end. */
	let over: string | undefined;
	function hold(event: PointerEvent, type: WidgetType) {
		if (event.button !== 0 || !draft) return;
		const card = (event.currentTarget as HTMLElement).closest('[data-widget]')!;
		const { left, top, width, height } = card.getBoundingClientRect();
		const { clientX: x, clientY: y } = event;
		held = { type, before: draft, x, y, dx: x - left, dy: y - top, width, height };
		over = type;
	}
	const EDGE = 60;
	function drag(event: PointerEvent) {
		if (!held || !draft) return;
		held.x = event.clientX;
		held.y = event.clientY;
		const main = document.getElementById('main')!;
		const { top, bottom } = main.getBoundingClientRect();
		if (held.y < top + EDGE) main.scrollBy(0, -12);
		else if (held.y > bottom - EDGE) main.scrollBy(0, 12);
		const target = document.elementFromPoint(held.x, held.y)?.closest<HTMLElement>('[data-widget]')
			?.dataset.widget;
		if (target === over) return;
		over = target;
		if (!target || target === held.type) return;
		draft = moveTo(
			draft,
			held.type,
			draft.findIndex(({ type }) => type === target),
		);
	}
	function drop() {
		if (!held) return;
		const { type } = held;
		stop();
		sayPlace(type);
		void focusHandle(type);
	}
	const stop = () => (held = undefined);
	function dropBack() {
		if (!held) return;
		draft = held.before;
		stop();
	}

	const spans: Record<number, string> = {
		1: '',
		2: 'sm:col-span-2',
		3: 'sm:col-span-2 xl:col-span-3',
		4: 'sm:col-span-2 xl:col-span-4',
	};

	let settingUp = $state(false);
	async function setUp(body: { skip: SetupStep } | { hide: true } | { restore: true }) {
		settingUp = true;
		const done = await api('POST', 'dashboard/setup', body);
		settingUp = false;
		if (!done.ok) {
			toast.error('This was not saved', { description: done.message });
			return;
		}
		view = done.data;
		if ('restore' in body)
			toast.success('Setup steps are back', { description: 'They are above your widgets.' });
		// The pressed button is gone.
		document.getElementById('main')?.focus();
	}
</script>

<svelte:window
	onpointermove={drag}
	onpointerup={drop}
	onpointercancel={dropBack}
	onkeydown={(event) => event.key === 'Escape' && dropBack()}
/>
<LeaveGuard
	{dirty}
	thing="layout"
	title="Discard changes?"
	description="You changed your widgets. Leave without saving the layout?"
	confirm="Discard"
/>

<PageHeader
	title="Workspace"
	context={editing ? '01 — Overview · Editing layout' : '01 — Overview'}
>
	{#if editing}
		{#if view?.canRestoreSetup}
			<Button
				variant="ghost"
				disabled={busy || settingUp}
				onclick={() => void setUp({ restore: true })}
			>
				Show setup steps
			</Button>
		{/if}
		<Button variant="outline" disabled={busy} onclick={cancel}>Cancel</Button>
		<Button disabled={busy} onclick={save}>Done</Button>
	{:else if view && !isDemo()}
		<Button id="edit-layout" variant="outline" onclick={edit}>
			<LayoutGrid aria-hidden="true" />
			Edit layout
		</Button>
	{/if}
</PageHeader>
<p class="sr-only" role="status">{said}</p>
<p id="dashboard-hint" hidden>Use the arrow keys to move the widget</p>

{#if view?.setup && !editing}
	<DashboardSetup
		setup={view.setup}
		busy={settingUp}
		onskip={(skip) => void setUp({ skip })}
		onhide={() => void setUp({ hide: true })}
	/>
{/if}

{#if !view}
	{#if result && !result.ok}
		<Card padding={0}>
			<TableState title="Unable to load your dashboard" message={result.message} onretry={load} />
		</Card>
	{:else}
		<div class="grid gap-5 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
			{#each { length: 4 } as _, index (index)}<Skeleton class="h-38" />{/each}
		</div>
	{/if}
{:else if layout.length === 0 && !editing}
	<div class="border">
		<Empty title="No widgets yet" text="Choose widgets from the library to build your workspace.">
			{#if !isDemo()}
				<Button variant="outline" onclick={edit}>
					<LayoutGrid aria-hidden="true" />
					Edit layout
				</Button>
			{/if}
		</Empty>
	</div>
{:else}
	<div class={editing ? 'grid items-start gap-8 2xl:grid-cols-[minmax(0,1fr)_20rem]' : ''}>
		<div class={editing ? 'relative border p-6' : ''}>
			<div class="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
				{#each layout as widget (widget.type)}
					{const lift = $derived(held?.type === widget.type ? held : undefined)}
					<div
						data-widget={widget.type}
						class={[
							'min-w-0',
							spans[widget.width],
							lift && 'border border-dashed border-primary bg-tech-line',
						]}
						style:height={lift && `${lift.height}px`}
					>
						{#if lift}
							<p
								class={[
									captionClass({ tracked: true, tone: 'inherit' }),
									'absolute flex items-center justify-center font-medium',
								]}
								style:width="{lift.width}px"
								style:height="{lift.height}px"
							>
								Drop here
							</p>
						{/if}
						<div
							class={['h-full', lift && 'pointer-events-none fixed z-40 -rotate-[1.5deg]']}
							style:left={lift && `${lift.x - lift.dx}px`}
							style:top={lift && `${lift.y - lift.dy}px`}
							style:width={lift && `${lift.width}px`}
							style:height={lift && `${lift.height}px`}
						>
							<DashboardWidget
								{widget}
								{editing}
								lifted={lift !== undefined}
								onhold={(event) => hold(event, widget.type)}
								onkey={(event) => onkey(event, widget.type)}
								onconfigure={() => settings?.ask(widget)}
								onremove={() => remove(widget.type)}
							/>
						</div>
					</div>
				{/each}
				{#if editing}
					<button
						type="button"
						onclick={() => void focus('#library-search')}
						class="flex min-h-38 cursor-pointer flex-col items-center justify-center gap-2 border border-dashed border-tech-mark p-5 hover:bg-muted"
					>
						<span class="flex size-8 items-center justify-center border bg-background">
							<Plus class="size-4" aria-hidden="true" />
						</span>
						<span class="font-medium">Add widget</span>
						<Caption as="span" tracked>From widget library</Caption>
					</button>
				{/if}
			</div>
			{#if editing}<Corners />{/if}
		</div>
		{#if editing}
			<WidgetLibrary
				available={view.available}
				added={layout.map(({ type }) => type)}
				onadd={add}
			/>
		{/if}
	</div>
	<WidgetSettings
		bind:this={settings}
		{view}
		onapply={(changed) =>
			(draft = layout.map((widget) => (widget.type === changed.type ? changed : widget)))}
	/>
{/if}

<AlertDialog
	bind:open={discarding}
	title="Discard changes?"
	description="You changed your widgets. Leave edit mode without saving the layout?"
	confirm="Discard"
	cancel="Keep editing"
	destructive
	onconfirm={leave}
/>
