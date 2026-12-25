/** What a module removes or finishes by time. A task that fails stops none of the others. */
export interface Cleanup {
	/** When the server starts and then once a day. */
	daily: (task: () => Promise<unknown>) => void;
	/** For what has to happen on the day that a person chose: at the start and then every hour. */
	hourly: (task: () => Promise<unknown>) => void;
}

const HOUR = 60 * 60 * 1000;

/**
 * The tasks of one server. A module registers its own in a function that takes this, see
 * `index.ts`: nothing is registered by an import, so the order of imports changes nothing.
 */
export function createCleanup(onError: (error: unknown) => void) {
	const tasks = {
		daily: [] as (() => Promise<unknown>)[],
		hourly: [] as (() => Promise<unknown>)[],
	};
	/** One after another, in the order in which they were registered. */
	const run = async (list: (() => Promise<unknown>)[]) => {
		for (const task of list) {
			try {
				await task();
			} catch (error) {
				onError(error);
			}
		}
	};

	return {
		daily: (task) => void tasks.daily.push(task),
		hourly: (task) => void tasks.hourly.push(task),
		/** Runs everything, the daily tasks first, and then keeps doing so. */
		async start(): Promise<void> {
			await run(tasks.daily);
			await run(tasks.hourly);
			setInterval(() => run(tasks.daily), 24 * HOUR).unref();
			setInterval(() => run(tasks.hourly), HOUR).unref();
		},
	} satisfies Cleanup & { start: () => Promise<void> };
}
