// Saves the result of a file import. Each collection is one server call, so a
// failure never leaves half a collection behind. The caller passes the API, so
// the order and the naming can be tested without a server.

import { uniqueName } from "./collection-builder.js";

export const COLLECTION_LIMIT = 50;

export function countImport(results) {
	const collections = results.flatMap((result) => result.collections ?? []);
	return {
		collections: collections.length,
		requests: collections.reduce((sum, collection) => sum + collection.requests.length, 0),
		environments: results.filter((result) => result.kind === "environment" && !result.environment.global).length,
		globals: results.filter((result) => result.environment?.global).reduce((sum, result) => sum + result.environment.variables.length, 0),
	};
}

/** New globals join the old ones. A global that exists keeps its value: the import must not overwrite it. */
export function mergeGlobals(current, incoming, limit = 100) {
	const names = new Set(current.map((row) => row.key.toLowerCase()));
	const added = incoming.filter((row) => !names.has(row.key.toLowerCase())).slice(0, Math.max(0, limit - current.length));
	return { variables: [...current, ...added], added: added.length, skipped: incoming.length - added.length };
}

/**
 * Saves everything in order and stops at the first failure.
 * Returns what was saved, and the error message when something was not.
 */
export async function applyImport(results, { collectionNames = [], environmentNames = [], createCollection, createEnvironment, addGlobals }) {
	const saved = { collections: [], environments: [], globals: null, error: null };
	const takenCollections = new Set(collectionNames.map((name) => name.toLocaleLowerCase()));
	const takenEnvironments = new Set(environmentNames.map((name) => name.toLocaleLowerCase()));
	let current = "";
	try {
		for (const result of results) {
			for (const collection of result.collections ?? []) {
				current = uniqueName(collection.name, takenCollections);
				saved.collections.push(await createCollection({ ...collection, name: current }));
			}
			if (!result.environment) continue;
			if (result.environment.global) {
				current = "global variables";
				saved.globals = await addGlobals(result.environment.variables);
			} else {
				current = uniqueName(result.environment.name, takenEnvironments);
				saved.environments.push(await createEnvironment({ name: current, variables: result.environment.variables }));
			}
		}
	} catch (error) {
		saved.error = `${current} was not imported. ${error.message}`;
	}
	return saved;
}
