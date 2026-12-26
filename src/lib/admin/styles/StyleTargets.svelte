<script lang="ts">
	import BaseIcon from '@lucide/svelte/icons/component';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { labelOfProperty } from '../../style-properties.ts';
	import { ROOT, entriesOf, type StyleEntry } from '../../styles.ts';
	import type { Design } from './design.svelte.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';

	/**
	 * Everything that styles the element, the strongest last: the base of its component, its classes
	 * and the element itself. A press on one makes the panel change it.
	 */
	interface Props {
		design: Design;
		shared: SharedStyles;
		/** The classes stay as they are. */
		readonly: boolean;
		onscope: (value: string) => void;
		onchange: (classes: string[]) => void;
		/** Asks for a new class with this name. Undefined: the person may not make one. */
		oncreate: ((name: string) => void) | undefined;
	}
	let { design, shared, readonly, onscope, onchange, oncreate }: Props = $props();

	const id = $props.id();
	const applied = $derived(design.applied);
	const mayManage = $derived(!!shared.library?.mayManage);
	const titleOf = (handle: string) => shared.classes.get(handle)?.title ?? `${handle} (gone)`;
	const isDraft = (handle: string) => shared.classes.get(handle)?.live === undefined;

	// ——— Order ———

	let dragged = $state<string>();
	/** The order while a class is on its way. */
	let moved = $state.raw<string[]>();
	const order = $derived(moved ?? applied);
	function placed(handle: string, to: number): string[] {
		const rest = order.filter((one) => one !== handle);
		return rest.toSpliced(to, 0, handle);
	}
	function finish() {
		if (moved && moved.join() !== applied.join()) onchange(moved);
		dragged = moved = undefined;
	}
	let box = $state<HTMLElement>();
	function onkeydown(event: KeyboardEvent, handle: string) {
		const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			if (mayManage) onscope(`class:${handle}`);
		} else if (readonly) return;
		else if (by !== 0 && event.altKey) {
			event.preventDefault();
			const to = applied.indexOf(handle) + by;
			if (to >= 0 && to < applied.length) onchange(placed(handle, to));
		} else if (event.key === 'Delete' || event.key === 'Backspace') {
			event.preventDefault();
			// Not the element on the canvas.
			event.stopPropagation();
			remove(handle);
		}
	}
	function remove(handle: string) {
		onchange(applied.filter((one) => one !== handle));
		box?.querySelector('input')?.focus();
	}

	// ——— Adding ———

	let search = $state('');
	let isOpen = $state(false);
	let at = $state(0);
	const words = $derived(search.trim().toLowerCase());
	const offers = $derived([
		...[...shared.classes.values()]
			.filter(
				({ handle, title }) => !applied.includes(handle) && title.toLowerCase().includes(words),
			)
			.map(({ handle, title, live }) => ({
				key: handle,
				title,
				note: live ? '' : 'Not published',
				run: () => onchange([...applied, handle]),
			})),
		...(oncreate &&
		words &&
		![...shared.classes.values()].some(({ title }) => title.toLowerCase() === words)
			? [
					{
						// Not a name that a class can have.
						key: '+',
						title: `Create “${search.trim()}”`,
						note: '',
						run: () => oncreate(search.trim()),
					},
				]
			: []),
	]);
	const current = $derived(offers[Math.min(at, offers.length - 1)]);
	function choose(offer: (typeof offers)[number] | undefined) {
		if (!offer) return;
		offer.run();
		search = '';
		at = 0;
		isOpen = false;
	}
	function ontype(event: KeyboardEvent) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (!isOpen) isOpen = true;
			else if (offers.length > 0) {
				at = (at + (event.key === 'ArrowDown' ? 1 : -1) + offers.length) % offers.length;
			}
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (isOpen) choose(current);
		} else if (event.key === 'Escape' && (isOpen || search)) {
			event.stopPropagation();
			isOpen = false;
			search = '';
		} else if (event.key === 'Backspace' && search === '' && applied.length > 0) {
			remove(applied.at(-1)!);
		}
	}

	// ——— Conflicts ———

	const placeOf = ({ breakpoint, state, property }: StyleEntry) =>
		`${breakpoint} ${state} ${property}`;
	/** `Rounded overrides the radius from Large.` */
	const conflicts = $derived.by(() => {
		const entries = applied.map((handle) =>
			entriesOf({ [ROOT]: shared.classes.get(handle)?.styles ?? {} }),
		);
		return applied.flatMap((later, index) =>
			applied.slice(0, index).flatMap((earlier, at) => {
				const places = new Set(entries[at]!.map(placeOf));
				const same = entries[index]!.filter((entry) => places.has(placeOf(entry)));
				const names = [...new Set(same.map(({ property }) => labelOfProperty(property)))];
				if (names.length === 0) return [];
				const more = names.length > 2 ? ` and ${names.length - 2} more` : '';
				return `${titleOf(later)} overrides ${names.slice(0, 2).join(', ')}${more} from ${titleOf(earlier)}.`;
			}),
		);
	});
	const badge =
		'flex h-6 max-w-full min-w-0 items-center border text-xs font-medium has-focus-visible:border-ring';
	const tone = (isChosen: boolean) =>
		isChosen
			? 'border-brand-secondary bg-brand-secondary text-brand-secondary-foreground'
			: 'bg-background';
</script>

<div>
	<div
		bind:this={box}
		role="group"
		aria-label="What is changed"
		class="relative flex flex-wrap items-center gap-1 border bg-secondary p-1.5"
	>
		{#if mayManage}
			<button
				type="button"
				aria-pressed={design.scope === 'base'}
				title="{design.baseTitle}: every element of this kind"
				class={[badge, tone(design.scope === 'base'), 'cursor-pointer gap-1 px-1.5']}
				onclick={() => onscope('base')}
			>
				<BaseIcon class="size-3 shrink-0" aria-hidden="true" />
				<span class="truncate">{design.baseTitle}</span>
			</button>
		{/if}
		{#if applied.length > 0}
			<ol class="contents" aria-label="Classes, the strongest last">
				{#each order as handle, index (handle)}
					{const title = $derived(titleOf(handle))}
					{const isChosen = $derived(design.scope === handle && design.edit?.kind === 'classes')}
					<li
						class={[badge, tone(isChosen), dragged === handle && 'opacity-50']}
						ondragover={(event) => {
							if (dragged === undefined) return;
							event.preventDefault();
							if (dragged !== handle) moved = placed(dragged, index);
						}}
						ondrop={(event) => {
							event.preventDefault();
							finish();
						}}
					>
						<!-- Not a button: Firefox does not drag buttons. -->
						<span
							role="button"
							tabindex="0"
							aria-label={title}
							aria-pressed={isChosen}
							draggable={!readonly}
							title={[
								isDraft(handle) ? 'Not published.' : '',
								mayManage ? 'Press to change the class.' : '',
								readonly ? '' : 'Drag it or press Alt and an arrow to change the order.',
							]
								.filter(Boolean)
								.join(' ')}
							class="flex h-full min-w-0 cursor-pointer items-center gap-1 px-1.5 outline-none"
							onclick={() => mayManage && onscope(`class:${handle}`)}
							onkeydown={(event) => onkeydown(event, handle)}
							ondragstart={(event) => {
								dragged = handle;
								// Firefox drags nothing without data.
								event.dataTransfer?.setData('text/plain', title);
							}}
							ondragend={() => (dragged = moved = undefined)}
						>
							<span class="truncate">{title}</span>
							{#if isDraft(handle)}
								<span class="size-1.5 shrink-0 bg-warning" aria-hidden="true"></span>
							{/if}
						</span>
						{#if !readonly}
							<button
								type="button"
								aria-label="Remove {title}"
								class="flex h-full w-5 shrink-0 cursor-pointer items-center justify-center opacity-70 hover:opacity-100"
								onclick={() => remove(handle)}
							>
								<X class="size-3" aria-hidden="true" />
							</button>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}
		<button
			type="button"
			aria-pressed={design.scope === 'element'}
			disabled={!mayManage}
			title="Only here. It is stronger than the classes."
			class={[badge, tone(design.scope === 'element'), 'not-disabled:cursor-pointer px-1.5']}
			onclick={() => onscope('element')}
		>
			<span class="truncate">{design.elementLabel}</span>
		</button>
		{#if !readonly}
			<div class="flex h-6 min-w-24 flex-1 items-center gap-1 px-1 text-muted-foreground">
				<Plus class="size-3 shrink-0" aria-hidden="true" />
				<input
					type="text"
					role="combobox"
					aria-label="Add a class"
					aria-expanded={isOpen}
					aria-controls="{id}-list"
					aria-autocomplete="list"
					aria-activedescendant={isOpen && current ? `${id}-${current.key}` : undefined}
					placeholder="Add class"
					autocomplete="off"
					spellcheck={false}
					maxlength={100}
					class="h-full w-full min-w-0 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
					bind:value={() => search, (next) => ((search = next), (at = 0), (isOpen = true))}
					onfocus={() => (isOpen = true)}
					onclick={() => (isOpen = true)}
					onblur={() => (isOpen = false)}
					onkeydown={ontype}
				/>
			</div>
			{#if isOpen}
				<ul
					id="{id}-list"
					role="listbox"
					aria-label="Classes"
					class="absolute top-full right-0 left-0 z-20 mt-1 max-h-60 overflow-y-auto border bg-popover p-1 text-popover-foreground"
				>
					{#each offers as offer (offer.key)}
						<!-- The keyboard is in the field above. -->
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<li
							id="{id}-{offer.key}"
							role="option"
							aria-selected={offer === current}
							class="flex min-h-7 cursor-pointer items-center justify-between gap-3 px-2 hover:bg-accent aria-selected:bg-accent"
							onpointerdown={(event) => event.preventDefault()}
							onclick={() => choose(offer)}
						>
							<span class="truncate">{offer.title}</span>
							{#if offer.note}
								<span class="shrink-0 text-xs text-muted-foreground">{offer.note}</span>
							{/if}
						</li>
					{:else}
						<li class="px-2 py-1 text-muted-foreground" role="presentation">
							{words
								? 'No class is called so.'
								: oncreate
									? 'Type a name to make a class.'
									: 'There are no other classes.'}
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</div>
	{#each conflicts as text (text)}
		<p class="mt-1.5 text-xs text-muted-foreground">{text}</p>
	{/each}
</div>
