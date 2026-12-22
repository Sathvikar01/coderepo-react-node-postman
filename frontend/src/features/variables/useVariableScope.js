import { useCallback, useEffect, useMemo, useState } from "react";
import { environmentApi } from "../environments/environment.api.js";
import { buildVariableScope } from "./variable-scope.js";
import { variablesApi } from "./variables.api.js";

/**
 * What each `{{name}}` means for the active request, for display only. The server resolves the real values.
 * `refreshKey` changes after a send or a saved edit, because scripts and people change values.
 */
export function useVariableScope({ collection, enabled, environmentId, environmentRevision, refreshKey, workspaceId }) {
	const [environment, setEnvironment] = useState(null);
	const [shared, setShared] = useState(null);

	useEffect(() => {
		if (!enabled || !environmentId) return setEnvironment(null);
		let active = true;
		environmentApi
			.get(environmentId)
			.then((loaded) => active && setEnvironment(loaded))
			.catch(() => active && setEnvironment(null));
		return () => {
			active = false;
		};
	}, [enabled, environmentId, environmentRevision]);

	useEffect(() => {
		setShared(null);
	}, [workspaceId]);

	useEffect(() => {
		if (!enabled) return setShared(null);
		let active = true;
		Promise.all([variablesApi.globals(), variablesApi.session(), environmentApi.secretAliases().catch(() => [])])
			.then(([globals, session, aliases]) => active && setShared({ globals, session, aliases }))
			.catch(() => {});
		return () => {
			active = false;
		};
	}, [enabled, refreshKey, workspaceId]);

	// Until every layer is loaded, an unknown name is "unknown" and never "not set".
	const ready = Boolean(shared) && (!environmentId || environment?._id === environmentId);
	const scopeFor = useCallback(
		(target) =>
			buildVariableScope({
				...(shared ?? {}),
				collection: target,
				environment: environment?._id === environmentId ? environment : null,
				ready,
			}),
		[shared, environment, environmentId, ready],
	);
	const scope = useMemo(() => scopeFor(collection), [scopeFor, collection]);
	return { scope, scopeFor };
}
