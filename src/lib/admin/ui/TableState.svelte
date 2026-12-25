<script lang="ts">
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';

	let { title, message, onretry }: { title: string; message: string; onretry: () => void } =
		$props();
</script>

<!-- An error in place of the rows. For an empty list use Empty. -->
<div class="flex flex-col items-center gap-2 px-6 py-10">
	<div class="w-full max-w-90"><Alert {title}>{message}</Alert></div>
	<Button onclick={onretry}>Retry</Button>
</div>
