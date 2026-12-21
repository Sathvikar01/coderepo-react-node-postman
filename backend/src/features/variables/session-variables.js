import { randomUUID } from "node:crypto";

// Values that scripts write with pm.environment.set, pm.globals.set and
// pm.collectionVariables.set. They belong to one person, live in memory only and
// are never written to the shared environment, collection or globals: a login
// script can save a token without giving it to the whole workspace.
export const SESSION_SCOPES = ["globals", "environment", "collection"];

const VALUES_PER_SCOPE = 100;
const OWNER_LIMIT = 1000;
const IDLE_MS = 12 * 60 * 60 * 1000;

/**
 * Lays session values over a stored scope. A null value hides the stored variable.
 * Returns the same object when there is nothing to change.
 */
export function withSessionValues(scope, values) {
	if (!values || values.size === 0) return scope;
	const kept = (scope?.variables ?? []).filter((variable) => !values.has(variable.key));
	const added = [...values]
		.filter(([, value]) => value !== null)
		.map(([key, value]) => ({ id: randomUUID(), key, kind: "plain", value, enabled: true, session: true }));
	return { ...(scope ?? {}), variables: [...kept, ...added] };
}

function writeTo(map, key, value) {
	if (!map.has(key) && map.size >= VALUES_PER_SCOPE) return false;
	map.set(key, value);
	return true;
}

/** A private copy for one collection run: its writes end with the run. */
export function copySession(session) {
	const scopes = Object.fromEntries(SESSION_SCOPES.map((scope) => [scope, new Map(session?.read(scope) ?? [])]));
	return { read: (scope) => scopes[scope], write: (scope, key, value) => writeTo(scopes[scope], key, value) };
}

export function createSessionVariableStore({ now = Date.now } = {}) {
	const owners = new Map();
	const ownerKey = (profileId, workspaceId) => `${profileId}:${workspaceId ?? "-"}`;

	function ownerScopes(profileId, workspaceId, { create = false } = {}) {
		const key = ownerKey(profileId, workspaceId);
		let owner = owners.get(key);
		if (owner && now() - owner.touchedAt > IDLE_MS) {
			owners.delete(key);
			owner = null;
		}
		if (!owner) {
			if (!create) return null;
			// The least recently used owner makes room, so memory stays bounded.
			if (owners.size >= OWNER_LIMIT) owners.delete(owners.keys().next().value);
			owner = { scopes: new Map() };
		}
		owner.touchedAt = now();
		owners.delete(key);
		owners.set(key, owner);
		return owner.scopes;
	}

	return {
		/** The session values of one person for one send. `scopeIds` names the active environment and collection. */
		session({ profileId, workspaceId = null, environmentId = null, collectionId = null }) {
			const ids = { globals: "", environment: environmentId, collection: collectionId };
			const scopeKey = (scope) => `${scope}:${ids[scope]}`;
			return {
				read: (scope) => (ids[scope] === null ? new Map() : (ownerScopes(profileId, workspaceId)?.get(scopeKey(scope)) ?? new Map())),
				write(scope, key, value) {
					if (ids[scope] === null) return false;
					const scopes = ownerScopes(profileId, workspaceId, { create: true });
					if (!scopes.has(scopeKey(scope))) scopes.set(scopeKey(scope), new Map());
					return writeTo(scopes.get(scopeKey(scope)), key, value);
				},
			};
		},
		list(profileId, workspaceId) {
			return [...(ownerScopes(profileId, workspaceId) ?? [])].flatMap(([scopeKey, values]) => {
				const [scope, scopeId] = scopeKey.split(":");
				return [...values].map(([key, value]) => ({ scope, scopeId: scopeId || null, key, value }));
			});
		},
		/** Clears one value, one scope or everything. Returns the number of removed values. */
		clear(profileId, workspaceId, { scope = null, scopeId = null, key = null } = {}) {
			const scopes = ownerScopes(profileId, workspaceId);
			if (!scopes) return 0;
			let removed = 0;
			for (const [name, values] of scopes) {
				if (scope && name !== `${scope}:${scopeId ?? ""}`) continue;
				if (key !== null) {
					if (values.delete(key)) removed += 1;
				} else {
					removed += values.size;
					values.clear();
				}
				if (values.size === 0) scopes.delete(name);
			}
			return removed;
		},
	};
}

export const sessionVariables = createSessionVariableStore();
