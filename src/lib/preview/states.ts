/**
 * Shows a component as if the pointer or the focus was on it, for the section Components. The rules
 * of the site for these states get a second selector, because a page cannot be told to be in one.
 */
import { DEMO_MARK, type DemoState } from './messages.ts';

const MARK = 'data-snaga-state';
/** Not `\:hover`, which is a part of a class name. */
const PSEUDO = /(?<!\\):(hover|focus-visible|focus-within|focus)(?![-\w])/g;
/** A link too while it leads nowhere: its address is one of the values that are not there yet. */
const FOCUSABLE =
	':is(a, button, input:not([type=hidden]), select, textarea, summary, [tabindex]):not(:disabled)';

/** The selector with a copy of itself for marked elements. Undefined: it is about no such state. */
export function withMarks(selector: string): string | undefined {
	const marked = selector.replace(PSEUDO, `[${MARK}~=$1]`);
	return marked === selector ? undefined : `${selector}, ${marked}`;
}

export class States {
	#states: readonly DemoState[] = [];
	/** Rules that were changed, with their own selectors. */
	readonly #rules = new Map<CSSStyleRule, string>();
	/** How many rules a sheet had when it was read. */
	readonly #sheets = new Map<CSSStyleSheet, number>();
	/** The browser draws a frame around what has the focus. It weighs nothing, as that one. */
	readonly #outline = document.createElement('style');

	constructor() {
		this.#outline.textContent = `:where([${MARK}~=focus-visible]) { outline: auto; }`;
	}

	show(states: readonly DemoState[]) {
		this.#states = states;
		if (states.length > 0) {
			if (!this.#outline.isConnected) document.head.prepend(this.#outline);
			this.apply();
			return;
		}
		this.#outline.remove();
		for (const [rule, selector] of this.#rules) rule.selectorText = selector;
		this.#rules.clear();
		this.#sheets.clear();
		this.#mark();
	}

	/** Again and again: the site adds its styles and makes its elements when it needs them. */
	apply() {
		if (this.#states.length === 0) return;
		for (const sheet of document.styleSheets) {
			let rules: CSSRuleList;
			try {
				rules = sheet.cssRules;
			} catch {
				// Of another site, such as a font.
				continue;
			}
			if (this.#sheets.get(sheet) === rules.length) continue;
			this.#sheets.set(sheet, rules.length);
			this.#read(rules);
		}
		this.#mark();
	}

	#read(rules: CSSRuleList) {
		for (const rule of rules) {
			if (rule instanceof CSSStyleRule && !this.#rules.has(rule)) {
				const { selectorText } = rule;
				const marked = withMarks(selectorText);
				if (marked) {
					this.#rules.set(rule, selectorText);
					rule.selectorText = marked;
				}
			}
			if (rule instanceof CSSImportRule) {
				try {
					if (rule.styleSheet) this.#read(rule.styleSheet.cssRules);
				} catch {
					// Of another site.
				}
			} else if ('cssRules' in rule) this.#read(rule.cssRules as CSSRuleList);
		}
	}

	#mark() {
		const wanted = new Map<Element, Set<string>>();
		const add = (element: Element, state: string) =>
			wanted.set(element, (wanted.get(element) ?? new Set()).add(state));
		for (const demo of document.querySelectorAll(`[${DEMO_MARK}]`)) {
			if (this.#states.includes('hover')) {
				for (const element of demo.querySelectorAll('*')) add(element, 'hover');
			}
			if (!this.#states.includes('focus')) continue;
			for (const element of demo.querySelectorAll(FOCUSABLE)) {
				add(element, 'focus');
				add(element, 'focus-visible');
				for (let at: Element | null = element; at && at !== demo; at = at.parentElement) {
					add(at, 'focus-within');
				}
			}
		}
		for (const element of document.querySelectorAll(`[${MARK}]`)) {
			if (!wanted.has(element)) element.removeAttribute(MARK);
		}
		for (const [element, states] of wanted) {
			const text = [...states].join(' ');
			if (element.getAttribute(MARK) !== text) element.setAttribute(MARK, text);
		}
	}
}
