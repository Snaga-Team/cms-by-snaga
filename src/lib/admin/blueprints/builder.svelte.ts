import type { BlueprintView } from '../../server/blueprints/blueprint-types.ts';
import type { Card } from './blueprint-edit.ts';
import { FieldEdits } from './builder/field-edits.ts';
import { FieldMove } from './builder/field-move.svelte.ts';
import { FieldsetLinks } from './builder/fieldset-links.ts';
import { BuilderPlace } from './builder/place.svelte.ts';
import { Problems } from './builder/problems.svelte.ts';
import { Saving } from './builder/saving.svelte.ts';

export type { Panel } from './builder/place.svelte.ts';

/**
 * A blueprint that a person edits. Nothing reaches the file before Save. Screens know only this
 * class: each part does one thing, and here they are put together.
 */
export class Builder extends BuilderPlace {
	readonly #problems = new Problems(this);
	readonly #edits = new FieldEdits(this, this.#problems);
	readonly #fieldsets = new FieldsetLinks(this, this.#edits.patch);
	readonly #move = new FieldMove(this);
	readonly #saving = new Saving(this, this.#problems);

	/** Forgets the edits. */
	reset(view: BlueprintView) {
		this.start(view);
		this.#problems.errors = [];
		this.#saving.reset();
	}

	get errors() {
		return this.#problems.errors;
	}
	get loop() {
		return this.#problems.loop;
	}
	readonly forget = this.#problems.forget;
	readonly problemOf = this.#problems.problemOf;
	readonly errorOf = this.#problems.errorOf;
	readonly hasError = this.#problems.hasError;
	readonly sectionError = this.#problems.sectionError;

	readonly patch = this.#edits.patch;
	readonly add = this.#edits.add;
	readonly duplicate = this.#edits.duplicate;
	readonly remove = this.#edits.remove;
	readonly removeProblem = this.#edits.removeProblem;
	readonly draftWith = this.#edits.draftWith;
	readonly retype = this.#edits.retype;
	readonly addSeparate = this.#edits.addSeparate;
	readonly typeProblem = this.#edits.typeProblem;
	readonly restore = this.#edits.restore;
	readonly newSection = this.#edits.newSection;
	readonly newTab = this.#edits.newTab;
	/** Not during a save: the handles on their way are the ones that the file gets. */
	rename(card: Card, handle: string, leavesValues: boolean) {
		if (!this.saving) this.#edits.rename(card, handle, leavesValues);
	}

	readonly insertFieldset = this.#fieldsets.insertFieldset;
	readonly detach = this.#fieldsets.detach;
	readonly shareProblem = this.#fieldsets.shareProblem;
	readonly shared = this.#fieldsets.shared;
	readonly replaceShared = this.#fieldsets.replaceShared;

	get moving() {
		return this.#move.moving;
	}
	get spoken() {
		return this.#move.spoken;
	}
	readonly pick = this.#move.pick;
	readonly aim = this.#move.aim;
	readonly step = this.#move.step;
	readonly drop = this.#move.drop;
	readonly cancelMove = this.#move.cancelMove;

	get saving() {
		return this.#saving.saving;
	}
	get failure() {
		return this.#saving.failure;
	}
	/** The file changed after it was opened here. */
	get conflict() {
		return this.#saving.conflict;
	}
	/** Saved content changes with the blueprint, so the person looks first. */
	get reviewing() {
		return this.#saving.reviewing;
	}
	set reviewing(next) {
		this.#saving.reviewing = next;
	}
	readonly save = this.#saving.save;
}
