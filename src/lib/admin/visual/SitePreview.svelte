<script lang="ts" module>
	/**
	 * Where the page of the entry is. A new object each time there is something new to show.
	 * `refused`: the server answered that the values are wrong, so there is nothing to show yet.
	 */
	export type PreviewTarget = { href: string | undefined } | 'unavailable' | 'refused';
</script>

<script lang="ts">
	import { onDestroy, untrack, type Snippet } from 'svelte';
	import {
		receive,
		send,
		type Box,
		type FromPage,
		type PageKey,
		type Pick,
		type ToPage,
	} from '../../preview/messages.ts';
	import AnchorLines from './AnchorLines.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';

	/** The page of the site with the working copy, in a window of its own. */
	interface Props {
		/** Undefined: not known yet. */
		target: PreviewTarget | undefined;
		thing: string;
		/** The site works as for a visitor, and nothing is chosen in it. */
		interactive: boolean;
		/** Of the chosen field, such as `intro` or `slides.0.image`. */
		selected: string | undefined;
		/** Its name, for the frame around it. */
		label: string | undefined;
		/** Undefined: something that cannot be chosen. */
		onselect: (path: string | undefined) => void;
		onkey: (key: PageKey, isUp: boolean) => void;
		/** For the canvas: how a click chooses. */
		pick?: Pick | undefined;
		/** For the canvas: the window of the site in CSS pixels, and how large it is shown. */
		size?: { width: number; height: number; scale: number } | undefined;
		/** Undefined: as the system has it. */
		theme?: 'light' | 'dark' | undefined;
		/** Elements that this person does not want to see. */
		hidden?: string[];
		/** Collection Lists that show their Empty slot. */
		emptied?: string[] | undefined;
		/** Drawn over the page instead of the plain frames. */
		overlay?: Snippet<[Extract<FromPage, { type: 'view' }>]> | undefined;
		/** Drawn over the page in any case. */
		others?: Snippet<[Extract<FromPage, { type: 'view' }>]> | undefined;
		/** What only the canvas needs. */
		onevent?: (message: FromPage) => void;
		/** The page has something new on it. */
		onshow?: () => void;
		/** Asks for the target again. */
		onretry: () => void;
		/** What the person can do without the page. */
		fallback?: string;
		/** Undefined: there is nothing else to open. */
		onform?: () => void;
		/** Has to position it. */
		class: string;
	}
	let {
		target,
		thing,
		interactive,
		selected,
		label,
		onselect,
		onkey,
		pick,
		size,
		theme,
		hidden = [],
		emptied = [],
		overlay,
		others,
		onevent,
		onshow,
		onretry,
		fallback = 'Your work is still available in Form.',
		onform,
		class: className,
	}: Props = $props();

	/** A page that has not reported by then is taken for a broken one. A late report repairs it. */
	const PATIENCE = 15_000;
	/** The same after the page has come: only its scripts are left to start. */
	const START = 3_000;

	const href = $derived(typeof target === 'object' ? target.href : undefined);
	let frame = $state<HTMLIFrameElement>();
	/** The page in the frame. A new object loads it again. */
	let opened = $state.raw<{ href: string }>();
	let status = $state<'loading' | 'ready' | 'failed'>('loading');
	let boxes = $state.raw<Extract<FromPage, { type: 'view' }>>({
		type: 'view',
		top: 0,
		selected: [],
		hovered: [],
		marked: [],
		empty: [],
		anchors: [],
		isMeasuring: false,
	});
	/** The page shows an older copy than the server has. */
	let stale = false;
	let top = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(timer));

	const page = () => frame?.contentWindow ?? undefined;
	export const tell = (message: ToPage) => {
		const to = page();
		if (to && status === 'ready') send(to, message);
	};
	/** The page is of the same site, so the editor of a formatted text can work in it. */
	export const find = (selector: string) =>
		frame?.contentDocument?.querySelector<HTMLElement>(selector) ?? undefined;
	export const document = () => (status === 'ready' && frame?.contentDocument) || undefined;
	function load(next: string) {
		opened = { href: next };
		status = 'loading';
		stale = false;
		wait(PATIENCE);
	}
	function wait(time: number) {
		clearTimeout(timer);
		timer = setTimeout(() => (status = 'failed'), time);
	}
	/** False after a link of the site has led somewhere else. */
	function isHome() {
		if (!opened) return false;
		try {
			const { pathname, search } = page()!.location;
			const home = new URL(opened.href, location.origin);
			return pathname === home.pathname && search === home.search;
		} catch {
			// Another site.
			return false;
		}
	}
	function refresh(next: string) {
		stale = false;
		opened!.href = next;
		send(page()!, { type: 'refresh', href: next });
	}

	$effect(() => {
		void target;
		untrack(() => {
			if (href === undefined) {
				opened = undefined;
				status = 'loading';
				clearTimeout(timer);
			} else if (!opened || status === 'failed') load(href);
			else if (status === 'loading' || (interactive && !isHome())) stale = true;
			else refresh(href);
		});
	});
	const setMode = () => send(page()!, { type: 'mode', interactive, top, pick });
	const choose = (scroll: boolean) => send(page()!, { type: 'select', path: selected, scroll });

	$effect(() => {
		void pick;
		untrack(() => {
			if (status !== 'ready' || interactive) return;
			setMode();
			// Another width moves everything.
			choose(true);
		});
	});
	$effect(() => {
		if (status === 'ready') send(page()!, { type: 'hide', paths: hidden });
	});
	$effect(() => {
		if (status === 'ready') send(page()!, { type: 'empty', paths: emptied });
	});
	let wasInteractive = false;
	$effect(() => {
		const isBack = wasInteractive && !interactive;
		wasInteractive = interactive;
		untrack(() => {
			if (status !== 'ready') return;
			if (!isBack || isHome()) {
				setMode();
				if (stale && href) refresh(href);
			} else if (href) load(href);
		});
	});

	/** What the page itself has told, so it does not scroll to it. */
	let told: string | undefined;
	$effect(() => {
		void selected;
		untrack(() => {
			if (status === 'ready') choose(!interactive && selected !== told);
			told = undefined;
		});
	});

	function onmessage(event: MessageEvent) {
		const message = receive<FromPage>(event, page());
		if (!message) return;
		if (message.type === 'view') {
			// On its way when the preview began. The place to return to is already known.
			if (interactive) return;
			({ top } = message);
			boxes = message;
		} else if (message.type === 'key' && message.code === 'KeyK') {
			// The search is not a matter of the screen around, see `CommandPalette`.
			const { key, code, ctrl: ctrlKey, meta: metaKey, shift: shiftKey, isUp } = message;
			const init = { key, code, ctrlKey, metaKey, shiftKey, cancelable: true };
			if (!isUp) window.dispatchEvent(new KeyboardEvent('keydown', init));
		} else if (message.type === 'key') onkey(message, message.isUp);
		else if (message.type === 'select') {
			told = message.path === selected ? undefined : message.path;
			onselect(message.path);
		} else if (message.type !== 'ready' && message.type !== 'refreshed') onevent?.(message);
		else if (message.ok) {
			clearTimeout(timer);
			status = 'ready';
			if (message.type === 'ready') {
				setMode();
				choose(top === 0);
			}
			if (stale && href && (!interactive || isHome())) refresh(href);
			onshow?.();
		} else if (!interactive || isHome()) {
			clearTimeout(timer);
			status = 'failed';
		}
	}

	const place = ({ x, y, width, height }: Box) =>
		`left: ${x}px; top: ${y}px; width: ${width}px; height: ${height}px`;
</script>

<svelte:window {onmessage} />

{#snippet notice(title: string, text: string, isFailure: boolean)}
	<div class="absolute inset-0 flex items-start justify-center overflow-y-auto bg-page p-6">
		<section class="w-80 max-w-full border bg-popover text-popover-foreground" aria-label={title}>
			<h2 class="border-b p-4 text-base font-semibold">{title}</h2>
			<div class="p-4">
				{#if isFailure}<Alert>{text}</Alert>{:else}<p class="text-muted-foreground">{text}</p>{/if}
				<div class="mt-4 flex gap-2">
					{#if isFailure}<Button onclick={onretry}>Retry</Button>{/if}
					{#if onform}<Button variant="outline" onclick={onform}>Open Form</Button>{/if}
				</div>
			</div>
		</section>
	</div>
{/snippet}

<section class={['overflow-hidden', className]} aria-label="Site preview">
	{#if opened}
		{#key opened}
			<!-- The site follows the system, as for a visitor, and not the theme of the CMS. -->
			<iframe
				bind:this={frame}
				src={opened.href}
				title="Page of the site"
				onload={() => status === 'loading' && wait(START)}
				style={size &&
					`width: ${size.width}px; height: ${size.height}px; transform: scale(${size.scale})`}
				class={[
					'origin-top-left bg-[Canvas]',
					!size && 'size-full',
					theme === 'light'
						? 'scheme-light'
						: theme === 'dark'
							? 'scheme-dark'
							: 'scheme-light-dark',
				]}
			></iframe>
		{/key}
		{#if status === 'ready' && !interactive && overlay}
			{@render overlay(boxes)}
		{:else if status === 'ready' && !interactive}
			<div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
				<AnchorLines anchors={boxes.anchors} {onselect} />
				{#each boxes.hovered as box, index (index)}
					<div class="absolute outline outline-info" style={place(box)}></div>
				{/each}
				{#each boxes.selected as box, index (index)}
					<div class="absolute outline-2 outline-info" style={place(box)}>
						{#if index === 0 && label}
							<span
								class={[
									'absolute -left-0.5 bg-info px-2 py-0.5 text-xs whitespace-nowrap text-info-foreground',
									box.y < 24 ? 'top-0' : 'bottom-full',
								]}
							>
								{label}
							</span>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
		{#if status === 'ready' && !interactive}{@render others?.(boxes)}{/if}
	{/if}
	{#if target === 'unavailable' || (opened && status === 'failed')}
		{@render notice('Preview unavailable', `The site did not respond. ${fallback}`, true)}
	{:else if target === 'refused'}
		{@render notice(
			'Nothing to show yet',
			'Some values are wrong. Correct them, and the page appears here.',
			false,
		)}
	{:else if target && href === undefined}
		{@render notice(
			'No page to show',
			`This ${thing} has no address on the site yet. It may need a slug, or its collection has no pages.`,
			false,
		)}
	{:else if status === 'loading' || !target}
		<div
			class="absolute inset-0 flex items-center justify-center bg-page text-muted-foreground"
			role="status"
		>
			Loading the page…
		</div>
	{/if}
</section>
