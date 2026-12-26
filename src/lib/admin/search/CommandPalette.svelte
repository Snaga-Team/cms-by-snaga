<script lang="ts">
	import { goto } from '$app/navigation';
	import ArrowDownUp from '@lucide/svelte/icons/arrow-down-up';
	import CornerDownLeft from '@lucide/svelte/icons/corner-down-left';
	import FileText from '@lucide/svelte/icons/file-text';
	import Image from '@lucide/svelte/icons/image';
	import LayoutTemplate from '@lucide/svelte/icons/layout-template';
	import Plus from '@lucide/svelte/icons/plus';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Search from '@lucide/svelte/icons/search';
	import User from '@lucide/svelte/icons/user';
	import { Dialog } from 'bits-ui';
	import { tick, untrack } from 'svelte';
	import { thingOf, PAGES } from '../../admin-path.ts';
	import type { SignedInData } from '../../server/handle.ts';
	import type { FoundType } from '../../server/search/search-api.ts';
	import type { Found, SearchData } from '../../server/search/search-types.ts';
	import { api } from '../api.ts';
	import { clearCache } from '../utilities/clear-cache.ts';
	import { navigation } from '../navigation.ts';
	import { isMac, palette } from './palette.svelte.ts';
	import NewEntry from '../content/NewEntry.svelte';
	import { isSearchKey, matchesWords } from './search.ts';
	import Caption from '../ui/Caption.svelte';
	import Kbd from '../ui/Kbd.svelte';
	import { overlayClass } from '../ui/overlay.ts';

	let { data }: { data: SignedInData } = $props();

	type Type = FoundType | 'actions' | 'navigation';
	interface Item {
		id: string;
		title: string;
		note: string;
		icon: typeof Search;
		/** Either a place to go to or something to do. */
		href?: string;
		act?: () => void;
	}
	const labels: Record<Type, string> = {
		entries: 'Pages & entries',
		files: 'Files',
		people: 'People',
		actions: 'Actions',
		navigation: 'Navigation',
	};
	const icons: Record<Found['kind'], typeof Search> = {
		page: FileText,
		entry: FileText,
		section: LayoutTemplate,
		file: Image,
		person: User,
	};

	let text = $state('');
	/** Undefined: all of them. */
	let type = $state<Type>();
	let answer = $state.raw<SearchData>();
	let failure = $state('');
	let pending = $state(false);
	/** Id of the row that the person has moved to. Otherwise it is the first one. */
	let moved = $state<string>();
	/** Enter came before the answer to the text. */
	let hurries = false;
	let input = $state<HTMLInputElement | null>(null);
	let list = $state<HTMLElement>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let asked = 0;

	type Where = SearchData['actions']['create'][number];
	let where = $state.raw<Where>();
	let creating = $state(false);

	const sees = (...sections: SignedInData['sections']) =>
		sections.some((section) => data.sections.includes(section));
	const actions = $derived.by((): Item[] => {
		const { create = [], mayClearCache = false } = answer?.actions ?? {};
		return [
			...create.map((where) => ({
				id: `new ${where.collection}`,
				title: `New ${thingOf(where.collection)}`,
				note: where.collection === PAGES ? 'Action' : where.title,
				icon: Plus,
				act: () => startEntry(where),
			})),
			...(mayClearCache
				? [
						{
							id: 'clear-cache',
							title: 'Clear cache',
							note: 'Utilities',
							icon: RefreshCw,
							act: () => void clearCache(),
						},
					]
				: []),
		];
	});
	const places = $derived(
		navigation.flatMap(({ label = 'Admin', items }) =>
			items
				.filter(({ path }) => path === '' || sees(path))
				.map(({ path, label: title, icon }): Item => ({
					id: `section ${path}`,
					title,
					note: label,
					icon,
					href: `/admin${path && `/${path}`}`,
				})),
		),
	);
	const types = $derived<Type[]>([
		...(sees('pages', 'collections', 'templates') ? ['entries' as const] : []),
		...(sees('assets') ? ['files' as const] : []),
		...(sees('users') ? ['people' as const] : []),
		...(actions.length > 0 ? ['actions' as const] : []),
		'navigation',
	]);
	const groups = $derived.by(() => {
		const search = text.trim();
		const local = (items: Item[]) =>
			items.filter(({ title, note }) => matchesWords(`${title} ${note}`, search));
		const remote = (one: FoundType) =>
			(answer?.found[one] ?? []).map(({ id, kind, title, note, href }): Item => ({
				id: `${one} ${id}`,
				title,
				note,
				icon: icons[kind],
				href,
			}));
		return types
			.filter((one) => !type || type === one)
			.map((one) => ({
				type: one,
				items:
					one === 'actions' ? local(actions) : one === 'navigation' ? local(places) : remote(one),
			}))
			.filter(({ items }) => items.length > 0);
	});
	const items = $derived(groups.flatMap(({ items }) => items));
	const active = $derived(items.find(({ id }) => id === moved) ?? items[0]);
	const idOf = ({ id }: Item) =>
		`palette-${id.replace(/[^\w-]/g, (sign) => `_${sign.codePointAt(0)}_`)}`;

	async function load() {
		const turn = ++asked;
		pending = true;
		const isRemote = type === 'entries' || type === 'files' || type === 'people';
		const query = new URLSearchParams({ search: text.trim(), ...(isRemote && { type: type! }) });
		const result = await api('GET', `search?${query}`);
		// A slow answer to an earlier text, or to a palette that is closed by now.
		if (turn !== asked) return;
		pending = false;
		if (result.ok) answer = result.data;
		// Old rows would look like an answer to the new text.
		else if (answer) answer = { ...answer, found: { entries: [], files: [], people: [] } };
		failure = result.ok ? '' : result.message;
		if (!hurries) return;
		hurries = false;
		await tick();
		if (active) open(active);
	}
	function ask(delay: number) {
		// The answer on its way is about something else now.
		asked++;
		pending = true;
		moved = undefined;
		hurries = false;
		if (list) list.scrollTop = 0;
		clearTimeout(timer);
		timer = setTimeout(() => void load(), delay);
	}
	$effect(() => {
		if (!palette.open) return;
		untrack(() => {
			text = '';
			type = undefined;
			failure = '';
			ask(0);
		});
		return () => {
			clearTimeout(timer);
			asked++;
		};
	});

	function move(step: 1 | -1) {
		if (!active) return;
		const at = items.indexOf(active) + step;
		moved = items[(at + items.length) % items.length]!.id;
		void tick().then(() => {
			// With the title of its group, when it is the first there.
			const row = active && document.getElementById(idOf(active));
			const isFirst = groups.some(({ items }) => items[0] === active);
			(isFirst ? row?.parentElement : row)?.scrollIntoView({ block: 'nearest' });
			row?.scrollIntoView({ block: 'nearest' });
		});
	}
	function filter(step: 1 | -1) {
		const all = [undefined, ...types];
		type = all[(all.indexOf(type) + step + all.length) % all.length];
		ask(0);
	}
	function open({ href, act }: Item) {
		palette.open = false;
		if (href) void goto(href);
		else act?.();
	}
	function startEntry(chosen: Where) {
		where = { ...chosen };
		// After the focus is back where it was, so the next window returns it there too.
		setTimeout(() => (creating = true));
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		const { key, ctrlKey, metaKey, altKey, shiftKey } = event;
		if (ctrlKey || metaKey || altKey) return;
		if (key === 'ArrowDown') move(1);
		else if (key === 'ArrowUp') move(-1);
		else if (key === 'Tab') filter(shiftKey ? -1 : 1);
		else if (key === 'Enter') {
			if (pending && moved === undefined) hurries = true;
			else if (active) open(active);
		} else return;
		event.preventDefault();
	}
	function onshortcut(event: KeyboardEvent) {
		if (event.defaultPrevented || !isSearchKey(event, isMac())) return;
		if (palette.open) {
			event.preventDefault();
			if (!event.repeat) palette.open = false;
			return;
		}
		const { target } = event;
		// The editor of a formatted text keeps its keys, and another window its focus.
		if (target instanceof Element && target.closest('[contenteditable]')) return;
		if (document.querySelector('[role=dialog], [role=alertdialog], [role=menu]')) return;
		event.preventDefault();
		if (!event.repeat) palette.open = true;
	}

	const status = $derived(
		failure || (items.length > 0 ? '' : pending ? 'Searching…' : 'Nothing found'),
	);
</script>

<svelte:window onkeydown={onshortcut} />

<Dialog.Root bind:open={palette.open}>
	<Dialog.Portal>
		<Dialog.Overlay class={overlayClass} />
		<Dialog.Content
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				input?.focus();
			}}
			class="fixed top-4 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-160 -translate-x-1/2 flex-col border bg-popover text-popover-foreground outline-none sm:top-30 sm:max-h-[min(30rem,calc(100dvh-8.5rem))]"
		>
			<Dialog.Title class="sr-only">Search</Dialog.Title>
			<Dialog.Description class="sr-only">
				Arrows move through the results, Enter opens one, Tab changes the type.
			</Dialog.Description>
			<div class="flex h-10 shrink-0 items-center gap-2.5 border-b px-4">
				<Search class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				<input
					bind:this={input}
					bind:value={text}
					oninput={() => ask(150)}
					{onkeydown}
					type="text"
					role="combobox"
					aria-label="Search the admin"
					aria-autocomplete="list"
					aria-expanded="true"
					aria-controls="palette-results"
					aria-activedescendant={active && idOf(active)}
					placeholder="Search content, assets, actions…"
					autocomplete="off"
					spellcheck="false"
					maxlength="200"
					class="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
				/>
				<span role="status" class="contents">
					{#if type}
						<span class="border px-1.5 text-xs font-medium whitespace-nowrap">{labels[type]}</span>
					{/if}
				</span>
				<Dialog.Close tabindex={-1} aria-label="Close" class="cursor-pointer">
					<Kbd>Esc</Kbd>
				</Dialog.Close>
			</div>
			<div bind:this={list} class="min-h-0 overflow-y-auto p-1">
				<div id="palette-results" role="listbox" aria-label="Results" aria-busy={pending}>
					{#each groups as { type, items } (type)}
						<div role="group" aria-labelledby="palette-group-{type}">
							<Caption as="div" tracked id="palette-group-{type}" class="px-3 pt-3.5 pb-1">
								{labels[type]}
							</Caption>
							{#each items as item (item.id)}
								{const isActive = $derived(item === active)}
								<!-- The input has the focus and takes the keys. -->
								<svelte:element
									this={item.href ? 'a' : 'div'}
									id={idOf(item)}
									href={item.href}
									role="option"
									tabindex="-1"
									aria-selected={isActive}
									onpointermove={() => (moved = item.id)}
									onmousedown={(event: MouseEvent) => event.preventDefault()}
									onclick={(event: MouseEvent) => {
										// A new tab, as with any other link.
										if (item.href && (event.ctrlKey || event.metaKey || event.shiftKey)) return;
										event.preventDefault();
										open(item);
									}}
									class="flex h-9 cursor-pointer items-center gap-2.5 border-l-2 border-transparent pr-3 pl-2.5 aria-selected:border-primary aria-selected:bg-accent"
								>
									<item.icon class="size-4 shrink-0" aria-hidden="true" />
									<span class="truncate font-medium">{item.title}</span>
									<span class="min-w-0 flex-1 truncate text-muted-foreground">{item.note}</span>
									{#if isActive}
										<Kbd><CornerDownLeft aria-hidden="true" /></Kbd>
									{/if}
								</svelte:element>
							{/each}
						</div>
					{/each}
				</div>
				<div role="status">
					{#if status}<p class="px-3 py-4 text-muted-foreground">{status}</p>{/if}
					{#if answer?.incomplete && !pending}
						<p class="px-3 py-2 text-muted-foreground">
							Some files are missing here: their disk does not answer.
						</p>
					{/if}
				</div>
			</div>
			<div
				class="flex h-10 shrink-0 items-center gap-4 border-t bg-secondary px-4 text-xs text-muted-foreground"
			>
				<span class="flex items-center gap-1.5 max-sm:hidden">
					<Kbd><ArrowDownUp aria-hidden="true" /></Kbd> Navigate
				</span>
				<span class="flex items-center gap-1.5 max-sm:hidden">
					<Kbd><CornerDownLeft aria-hidden="true" /></Kbd> Open
				</span>
				<span class="flex items-center gap-1.5 max-sm:hidden"><Kbd>Esc</Kbd> Close</span>
				<button
					type="button"
					tabindex="-1"
					onmousedown={(event) => event.preventDefault()}
					onclick={() => filter(1)}
					class="ml-auto flex cursor-pointer items-center gap-1.5"
				>
					<Kbd>Tab</Kbd> Filter by type
				</button>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

{#if where}
	{#key where}
		<NewEntry
			bind:open={creating}
			collection={where.collection}
			locale={where.locale}
			route={where.route}
		/>
	{/key}
{/if}
