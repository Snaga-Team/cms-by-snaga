import { ANCHORS, boxOf } from '../elements.ts';
import type { AnchorPlace, FromPage, Gaze } from '../messages.ts';
import type { Appearance } from './appearance.ts';
import type { Now, Places } from './places.ts';

const partOf = (at: number, from: number, size: number) =>
	size > 0 ? Number(Math.min(1, Math.max(0, (at - from) / size)).toFixed(4)) : 0;

interface Options {
	now: Now;
	places: Places;
	appearance: Appearance;
	/** A frame would lie on the text that is being typed. */
	isWriting: () => boolean;
	tell: (message: FromPage) => void;
}

/** Tells the editor where the frames are and where the person looks, when it has changed. */
export class Look {
	readonly #options: Options;
	/** What the pointer is on. */
	#under: Element | undefined;
	#pointer = { x: 0, y: 0 };
	isMeasuring = false;
	/** Elements whose places the editor wants to know. */
	marked: string[] = [];
	#last = '';
	#lastGaze = '';
	#frame: number;

	constructor(options: Options) {
		this.#options = options;
		this.#frame = requestAnimationFrame(this.#look);
	}

	point({ target, altKey, clientX, clientY }: PointerEvent) {
		this.#pointer = { x: clientX, y: clientY };
		this.#under = target instanceof Element ? target : undefined;
		this.isMeasuring = altKey;
	}
	leave = () => (this.#under = undefined);
	/** The next frame tells everything anew. */
	restart() {
		this.leave();
		this.#last = '';
		this.#lastGaze = '';
	}
	stop() {
		cancelAnimationFrame(this.#frame);
	}

	/** Each frame, because anything can move an element: a scroll, a picture, an animation. */
	#look = () => {
		const { now, places, appearance, isWriting, tell } = this.#options;
		this.#frame = requestAnimationFrame(this.#look);
		appearance.apply();
		const empty = appearance.findEmpty();
		if (now.interactive) return;
		const under = this.#under;
		const hovered = under?.isConnected ? places.pathUnder(under) : undefined;
		const view: FromPage = {
			type: 'view',
			top: scrollY,
			selected: places.boxesAt(now.selected),
			hovered: isWriting() ? [] : places.boxesAt(hovered),
			marked: this.marked.flatMap((path) => {
				const box = places.placeAt(path);
				return box ? [{ path, box }] : [];
			}),
			empty,
			anchors: this.#findAnchors(),
			isMeasuring: this.isMeasuring,
		};
		const gaze: FromPage = { type: 'gaze', width: innerWidth, gaze: this.#gaze() };
		const place = JSON.stringify(gaze);
		if (place !== this.#lastGaze) {
			this.#lastGaze = place;
			tell(gaze);
		}
		const text = JSON.stringify(view);
		if (text === this.#last) return;
		this.#last = text;
		tell(view);
	};

	/** The editor draws them, so nothing of it is a part of the page. */
	#findAnchors(): AnchorPlace[] {
		const found = [...document.querySelectorAll(ANCHORS)].flatMap((element) => {
			// One of a shared section has no marks, and cards repeat theirs.
			const at = this.#options.places.ownerOf(element);
			if (!at) return [];
			const [box] = boxOf(at.range);
			return box && box.y >= 0 && box.y <= innerHeight
				? [{ path: at.path, id: element.id, y: box.y }]
				: [];
		});
		return found.sort((one, other) => one.y - other.y);
	}

	#gaze(): Gaze {
		const { places } = this.#options;
		const { scrollHeight } = document.documentElement;
		const centre = partOf(scrollY + innerHeight / 2, 0, scrollHeight);
		if (!this.#under?.isConnected) return { centre };
		const inner = places.elements.around(this.#under).at(-1) ?? '';
		const own = inner === '' ? undefined : places.placeAt(inner);
		const box = own ?? places.placeAt('');
		if (!box) return { centre };
		return {
			centre,
			pointer: {
				path: own ? inner : '',
				x: partOf(this.#pointer.x, box.x, box.width),
				y: partOf(this.#pointer.y, box.y, box.height),
			},
		};
	}
}
