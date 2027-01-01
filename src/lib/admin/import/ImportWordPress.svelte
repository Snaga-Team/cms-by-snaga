<script lang="ts">
	import { goto } from '$app/navigation';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import type { WpImportList } from '../../server/import/wordpress/wordpress-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { explain, sendFile } from '../assets/uploads.svelte.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import NotFound from '../NotFound.svelte';
	import ImportDrop from './ImportDrop.svelte';
	import ImportStep from './ImportStep.svelte';

	/** The two steps before there is an export on the server: to get the file, and to send it. */
	let { step }: { step: 'export' | 'upload' } = $props();

	const how = [
		{
			title: 'Open Tools → Export',
			text: 'It is in the menu of the admin of your WordPress site.',
		},
		{
			title: 'Choose All content and press Download Export File',
			text: 'No plugin is needed.',
		},
		{
			title: 'Keep the XML file',
			text: 'If the export has several files, keep all of them.',
		},
		{
			title: 'Leave the old site running until the import is done',
			text: 'Pictures are taken from it.',
		},
	];
	const inside = [
		'Posts, pages and custom post types, drafts too',
		'Categories, tags and menus',
		'Custom fields',
		'Addresses of pictures and other files',
	];
	const outside = [
		'The theme, widgets and the look of the site',
		'Settings of the site and of plugins',
		'Forms and other data that plugins keep for themselves',
		'Pictures and files themselves',
	];

	let result = $state.raw<ApiResult<WpImportList>>();
	let chosenLocale = $state('');
	/** What happens to the files now. */
	let busy = $state('');
	let refused = $state<{ file: string; message: string }>();

	const list = $derived(result?.ok ? result.data : undefined);
	/** Without the right to import there are only the instructions. */
	const mayManage = $derived(result?.ok === true);
	const locales = $derived(list?.locales ?? []);
	const locale = $derived(chosenLocale || (locales[0] ?? ''));

	async function load() {
		result = await api('GET', 'import/wordpress');
	}
	void load();

	async function upload(files: File[]) {
		refused = undefined;
		let id = '';
		const refuse = async (file: string, message: string) => {
			refused = { file, message };
			busy = '';
			// Half of an export is of no use.
			if (id) await api('DELETE', `import/wordpress/${id}`);
		};
		for (const [index, file] of files.entries()) {
			const part = files.length > 1 ? `file ${index + 1} of ${files.length}` : file.name;
			const show = (percent: number) => (busy = `Uploading ${part}, ${percent}%`);
			show(0);
			const name = encodeURIComponent(file.name);
			const path = id
				? `import/wordpress/${id}/files?name=${name}`
				: `import/wordpress?locale=${encodeURIComponent(locale)}&name=${name}`;
			const answer = await sendFile('POST', path, file, show, () => {}).answer;
			if (answer.status !== 201) return refuse(file.name, explain(answer));
			id = String(answer.body!.id);
		}
		const answer = await api('POST', `import/wordpress/${id}/read`);
		if (!answer.ok) return refuse(files[0]!.name, answer.message);
		await goto(`/admin/import/wordpress/${id}`);
	}
</script>

{#snippet things(title: string, items: string[], isInside: boolean)}
	<section class="min-w-0">
		<h3 class={['font-medium', isInside ? 'text-success-text' : 'text-danger-text']}>{title}</h3>
		<ul class="mt-3 flex flex-col gap-2">
			{#each items as item (item)}
				<li class="flex items-start gap-2">
					{#if isInside}
						<Check class="mt-0.5 size-4 shrink-0 text-success-text" aria-hidden="true" />
					{:else}
						<X class="mt-0.5 size-4 shrink-0 text-danger-text" aria-hidden="true" />
					{/if}
					{item}
				</li>
			{/each}
		</ul>
	</section>
{/snippet}

{#if result?.ok === false && result.status === 404}
	<NotFound thing="Page" />
{:else if step === 'export'}
	<ImportStep
		source="wordpress"
		step="export"
		links={{ upload: mayManage ? '/admin/import/wordpress/upload' : undefined }}
		title="Export the old site"
		note="WordPress makes the file itself. It takes a few minutes."
		{next}
	>
		<div class="flex max-w-180 flex-col gap-6">
			<Card as="section">
				<h2 class="text-base font-medium">In your WordPress admin</h2>
				<ol class="mt-4">
					{#each how as { title, text }, index (title)}
						<li class="group relative flex gap-3 pb-6 last:pb-0">
							<span
								class="absolute top-6 bottom-0 left-3 w-px bg-border group-last:hidden"
								aria-hidden="true"
							></span>
							<span
								class="flex size-6 shrink-0 items-center justify-center border border-foreground font-mono text-xs"
								aria-hidden="true"
							>
								{index + 1}
							</span>
							<div class="min-w-0 pt-0.5">
								<p class="font-medium">{title}</p>
								<p class="mt-1">{text}</p>
							</div>
						</li>
					{/each}
				</ol>
			</Card>
			<Card as="section">
				<h2 class="text-base font-medium">What the file has</h2>
				<div class="mt-4 flex flex-col gap-6">
					{@render things('In the file', inside, true)}
					{@render things('Not in the file', outside, false)}
				</div>
			</Card>
		</div>
	</ImportStep>
{:else}
	<ImportStep
		source="wordpress"
		step="upload"
		links={{ export: '/admin/import/wordpress' }}
		title="Upload the export"
		note="Next you will see what can be moved and what cannot."
		back={{ href: '/admin/import/wordpress', label: 'Back' }}
	>
		{#if result?.ok === false}
			<Alert variant="info" title="You can’t upload an export">
				<p>{result.message}</p>
			</Alert>
		{:else}
			<div class="flex max-w-180 flex-col gap-4">
				{#if locales.length > 1}
					<Field id="wordpress-locale" label="Language of the old site" class="max-w-80">
						{#snippet children(attributes)}
							<Select
								{...attributes}
								value={locale}
								options={locales.map((one) => ({ value: one, label: localeName(one) }))}
								onchange={(value) => (chosenLocale = value)}
								disabled={!!busy}
							/>
						{/snippet}
					</Field>
				{/if}
				{#if refused}
					<Alert title="{refused.file} was not accepted"><p>{refused.message}</p></Alert>
				{/if}
				<ImportDrop
					label="Export of WordPress"
					{busy}
					title="Drop the export here"
					released="Release to upload"
					hint="XML · up to 100 MB each · all files of one export together"
					button="Choose files"
					accept=".xml,text/xml,application/xml"
					multiple
					onfiles={(files) => void upload(files)}
				/>
				<p class="text-muted-foreground">
					Nothing is written to the site now. The file has personal data in it, so it is deleted
					after seven days.
				</p>
			</div>
		{/if}
	</ImportStep>
{/if}

{#snippet next()}
	{#if mayManage}
		<Button size="lg" href="/admin/import/wordpress/upload">I have the file</Button>
	{/if}
{/snippet}
