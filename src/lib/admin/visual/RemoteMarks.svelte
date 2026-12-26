<script lang="ts">
	import MousePointer2 from '@lucide/svelte/icons/mouse-pointer-2';
	import type { Box } from '../../preview/messages.ts';
	import type { CopyPerson } from '../../server/visual/copy-types.ts';
	import { breakpointOf } from './canvas.ts';
	import type { Presence } from './presence.svelte.ts';
	import { firstNameOf, toneOf } from './presence.ts';

	/** The other people over the page of the site: what they have chosen, and where they point. */
	interface Props {
		presence: Presence;
		/** Where the things on the page are, by path. */
		places: { path: string; box: Box }[];
		/** What a choice has a frame around. */
		frameOf: (path: string) => string | undefined;
		/** Of the form. In another language the same element says something else. */
		locale: string;
		/** Of the site, for the person who looks. */
		width: number;
		scale: number;
	}
	let { presence, places, frameOf, locale, width, scale }: Props = $props();

	/** Someone who does not move the pointer is likely to do something else. */
	const IDLE = 10_000;
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 2000);
		return () => clearInterval(timer);
	});

	const boxes = $derived(new Map(places.map(({ path, box }) => [path, box])));
	/** By frame, because several people can choose the same thing. */
	const frames = $derived.by(() => {
		const found = new Map<string, CopyPerson[]>();
		for (const { person, spot } of presence.chosen) {
			const path = frameOf(spot);
			if (path && boxes.has(path)) found.set(path, [...(found.get(path) ?? []), person]);
		}
		return [...found];
	});
	const pointers = $derived(
		presence.settings.cursors
			? presence.people.flatMap((person) => {
					const { pointer, movedAt = 0 } = presence.gazes.get(person.client) ?? {};
					const box = pointer && boxes.get(pointer.path);
					if (!pointer || !box || person.locale !== locale) return [];
					// Another layout has the same element somewhere else, but not the same place in it.
					const isAlike = breakpointOf(person.width ?? width).handle === breakpointOf(width).handle;
					return [{ person, pointer, box, isAlike, isIdle: now - movedAt > IDLE }];
				})
			: [],
	);
	const place = ({ x, y, width, height }: Box) =>
		`left: ${x * scale}px; top: ${y * scale}px; width: ${width * scale}px; height: ${height * scale}px`;
</script>

{#snippet tag({ id, name }: CopyPerson)}
	<span class={['flex h-5 items-center px-1.5 text-xs whitespace-nowrap', toneOf(id).face]}>
		{firstNameOf(name)}
	</span>
{/snippet}

<div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
	{#each frames as [path, people] (path)}
		{const box = $derived(boxes.get(path)!)}
		<div
			data-remote={path}
			class={['absolute outline-2', toneOf(people[0]!.id).line]}
			style={place(box)}
		>
			{#if presence.settings.names}
				<!-- The name of the thing itself is on the left. -->
				<span class={['absolute -right-0.5 flex', box.y * scale < 24 ? 'top-0' : 'bottom-full']}>
					{#each people as person (person.client)}{@render tag(person)}{/each}
				</span>
			{/if}
		</div>
	{/each}
	{#each pointers as { person, pointer, box, isAlike, isIdle } (person.client)}
		{#if isAlike}
			<div
				data-cursor={person.name}
				class={[
					'absolute top-0 left-0 flex items-start transition-[translate,opacity] duration-150 ease-linear motion-reduce:transition-none',
					isIdle && 'opacity-40',
				]}
				style:translate="{(box.x + pointer.x * box.width) * scale}px {(box.y +
					pointer.y * box.height) *
					scale}px"
			>
				<MousePointer2 class={['size-5 fill-background', toneOf(person.id).arrow]} />
				{#if presence.settings.names}
					<span class="mt-4 -ml-1">{@render tag(person)}</span>
				{/if}
			</div>
		{:else if pointer.path !== ''}
			<div
				data-pointed={person.name}
				class={['absolute outline outline-dashed', toneOf(person.id).line, isIdle && 'opacity-40']}
				style={place(box)}
			></div>
		{/if}
	{/each}
</div>
