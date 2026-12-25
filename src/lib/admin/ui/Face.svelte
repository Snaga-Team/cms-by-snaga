<script lang="ts">
	import { toneOf } from '../visual/presence.ts';
	import { initialsOf } from '../access/users.ts';

	/** The square of a person who has the entry open. Its name has to be next to it, or in `title`. */
	let {
		person,
		size = 'size-6',
		title,
	}: { person: { id: string; name: string }; size?: string; title?: string } = $props();
</script>

<span
	class={['flex shrink-0 items-center justify-center text-xs', size, toneOf(person.id).face]}
	title={title ?? person.name}
	aria-hidden="true"
>
	{initialsOf(person.name)}
</span>
