import { toast } from 'svelte-sonner';
import {
	assetTypeNames,
	assetTypes,
	FONT_ADVICE,
	formatSize,
	isFont,
	listTypes,
} from '../../asset-types.ts';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import type { Container } from '../../server/assets/asset-schemas.ts';
import { changes } from '../changes.svelte.ts';
import { count } from '../format.ts';

export interface UploadItem {
	id: number;
	file: File;
	/** Picture from the computer of the person. Empty for other files. */
	preview: string;
	/** `optimizing`: the server has the file and makes it ready. */
	state: 'waiting' | 'sending' | 'optimizing' | 'ready' | 'duplicate' | 'refused' | 'failed';
	/** Sent part, from 0 to 100. */
	progress: number;
	message: string;
	/** The same file in the library, or the added one. */
	asset: AssetRow | undefined;
	/** Add it although the library has the same file. */
	copy: boolean;
}

type Answer = { status: number; body: Record<string, unknown> | undefined };

/** `fetch` does not tell how much is sent. */
export function sendFile(
	method: 'POST' | 'PUT',
	path: string,
	file: File,
	/** Sent part, from 0 to 100. */
	onprogress: (percent: number) => void,
	/** The server has the whole file. */
	onsent: () => void,
): { request: XMLHttpRequest; answer: Promise<Answer> } {
	const request = new XMLHttpRequest();
	request.open(method, `/admin/api/${path}`);
	request.setRequestHeader('content-type', 'application/octet-stream');
	request.upload.onprogress = ({ loaded, total }) =>
		onprogress(total ? Math.round((loaded / total) * 100) : 0);
	request.upload.onload = onsent;
	const answer = new Promise<Answer>((resolve) => {
		request.onloadend = () => {
			let body: Answer['body'];
			try {
				body = JSON.parse(request.responseText);
			} catch {
				body = undefined;
			}
			resolve({ status: request.status, body });
		};
	});
	request.send(file);
	return { request, answer };
}

/** The answer of the CMS explains itself. Other servers on the way answer without a reason. */
export function explain({ status, body }: Answer): string {
	if (typeof body?.message === 'string') return body.message;
	if (status === 413) {
		return 'The server does not accept files this large. Ask the developer to raise its limit.';
	}
	return status === 0 ? 'The upload was interrupted.' : 'Something went wrong.';
}

/** Files on their way to the library. Lives outside the dialog, so closing it stops nothing. */
class Uploads {
	items = $state<UploadItem[]>([]);
	container = $state.raw<Container>();
	folder = $state('');
	/** The dialog is on the screen. */
	shown = $state(false);
	/** Where the files go cannot change any more. */
	started = $state(false);
	#request: XMLHttpRequest | undefined;
	#nextId = 0;

	readonly waiting = $derived(this.items.filter(({ state }) => state === 'waiting'));
	readonly running = $derived(
		this.items.some(({ state }) => state === 'sending' || state === 'optimizing'),
	);
	readonly ready = $derived(this.items.filter(({ state }) => state === 'ready'));
	/** Something is on its way or waits for a decision. */
	readonly unfinished = $derived(this.started && this.ready.length < this.items.length);

	/** Shows the running queue, or a new one. */
	open(container: Container, folder: string) {
		this.shown = true;
		if (this.running) return;
		this.clear();
		this.container = container;
		this.folder = folder;
	}

	add(files: Iterable<File>) {
		for (const file of files) {
			const problem = this.#problemOf(file);
			this.items.push({
				id: this.#nextId++,
				file,
				preview: !problem && file.type.startsWith('image/') ? URL.createObjectURL(file) : '',
				state: problem ? 'refused' : 'waiting',
				progress: 0,
				message: problem,
				asset: undefined,
				copy: false,
			});
		}
	}

	/** What is already clear without sending the file. The server checks the contents. */
	#problemOf(file: File): string {
		const { types, maxSize } = this.container!;
		const name = file.name.toLowerCase();
		if (/\.(ttf|otf|woff|ttc)$/.test(name) && types.some(isFont)) return FONT_ADVICE;
		// Many systems do not know the type of a font, or call it in another way.
		const known = name.endsWith('.woff2')
			? 'woff2'
			: assetTypeNames.find((type) => assetTypes[type].mime === file.type);
		if ((file.type || known) && (!known || !types.includes(known))) {
			return `Unsupported format. Use ${listTypes(types)}.`;
		}
		const limit = maxSize * 1024 * 1024;
		if (file.size <= limit) return '';
		return `${formatSize(file.size)} exceeds the ${formatSize(limit)} limit.`;
	}

	/** Another container takes other files, so everything is checked again. */
	moveTo(container: Container) {
		const files = this.items.map(({ file }) => file);
		this.clear();
		this.container = container;
		this.folder = '';
		this.add(files);
	}

	remove(item: UploadItem) {
		if (item.preview) URL.revokeObjectURL(item.preview);
		this.items = this.items.filter(({ id }) => id !== item.id);
	}

	clear() {
		for (const { preview } of this.items) if (preview) URL.revokeObjectURL(preview);
		this.items = [];
		this.started = false;
	}

	/** One file after another. Files that are ready, refused or failed are left alone. */
	async start() {
		if (this.running) return;
		this.started = true;
		// Closing the tab would stop the upload, so the browser asks first.
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		addEventListener('beforeunload', warn);
		let item: UploadItem | undefined;
		while ((item = this.items.find(({ state }) => state === 'waiting'))) await this.#upload(item);
		removeEventListener('beforeunload', warn);
		if (this.shown) return;
		const text = `${this.ready.length} of ${count(this.items.length, 'file')} ready`;
		if (this.unfinished) toast.warning(text, { description: 'Open Uploads to see the rest.' });
		else toast.success(text);
	}

	retry(items: UploadItem[]) {
		for (const item of items) item.state = 'waiting';
		void this.start();
	}

	/** The choice for a file that the library already has. */
	resolve(item: UploadItem, choice: 'existing' | 'copy') {
		if (choice === 'existing') {
			item.state = 'ready';
			return;
		}
		item.copy = true;
		this.retry([item]);
	}

	/** Files that are ready stay in the library. */
	stop() {
		for (const item of this.waiting) {
			item.state = 'failed';
			item.message = 'Stopped.';
		}
		this.#request?.abort();
	}

	async #upload(item: UploadItem) {
		item.state = 'sending';
		item.progress = 0;
		const query = new URLSearchParams({
			folder: this.folder,
			name: item.file.name,
			...(item.copy && { copy: '1' }),
		});
		const { request, answer } = sendFile(
			'POST',
			`assets/${this.container!.handle}/files?${query}`,
			item.file,
			(percent) => (item.progress = percent),
			() => (item.state = 'optimizing'),
		);
		this.#request = request;
		const { status, body } = await answer;
		if (status === 201) {
			item.state = 'ready';
			item.asset = body as typeof body & AssetRow;
			changes.assets++;
			return;
		}
		if (status === 409) {
			item.state = 'duplicate';
			item.asset = body!.existing as AssetRow;
			return;
		}
		item.message = explain({ status, body });
		item.state = status === 422 || (status === 413 && body?.error) ? 'refused' : 'failed';
	}
}

export const uploads = new Uploads();
