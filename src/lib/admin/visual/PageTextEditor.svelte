<script lang="ts">
	import type { Box } from '../../preview/messages.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import type { TextPlace } from './canvas-writing.svelte.ts';
	import type { PageForm } from '../templates/template-form.svelte.ts';

	/** The editor of a formatted text, next to where that text is on the page. */
	interface Props {
		form: PageForm;
		place: TextPlace & { mount?: HTMLElement };
		mount: HTMLElement;
		/** Of the element on the page. */
		box: Box;
		scale: number;
		stageHeight: number;
		/** The person can choose files from the library. */
		seesLibrary: boolean;
		originLocale: string;
		onclose: () => void;
	}
	let { form, place, mount, box, scale, stageHeight, seesLibrary, originLocale, onclose }: Props =
		$props();

	const path = $derived(place.path);
	const field = $derived(place.field);
</script>

<div
	class="absolute z-10 max-w-full"
	role="presentation"
	onkeydown={(event) => {
		if (event.key === 'Escape' && !event.defaultPrevented) onclose();
	}}
	style={box.y * scale < 48
		? `left: ${Math.max(0, box.x * scale)}px; top: ${(box.y + box.height) * scale + 8}px`
		: `left: ${Math.max(0, box.x * scale)}px; bottom: ${stageHeight - box.y * scale + 8}px`}
>
	{#await import('../content/RichTextEditor.svelte') then { default: RichTextEditor }}
		<RichTextEditor
			field={field as Extract<Field, { type: 'rich_text' }>}
			bind:value={() => form.read(path, form.shown), (next) => form.set(path, next)}
			readonly={false}
			control={{ id: `canvas-${path}`, 'aria-describedby': undefined }}
			library={{
				files: form.files,
				locale: form.locale,
				originLocale,
				seesLibrary,
				onfiles: form.learnFiles,
			}}
			{mount}
		/>
	{:catch}
		<p class="border bg-popover px-3 py-2 text-danger-text" role="alert">
			The editor did not load. Open the page again.
		</p>
	{/await}
</div>
