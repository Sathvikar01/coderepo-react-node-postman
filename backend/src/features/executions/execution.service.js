import { randomUUID } from "node:crypto";
import { AppError } from "../../shared/errors/app-error.js";
import { getConfig } from "../../shared/config/index.js";
import { LIMITS } from "../../shared/utils/limits.js";
import { bodyFiles, credentialFields, mapCredentials } from "../../shared/utils/request-model.js";
import { collectionRepository } from "../collections/collection.repository.js";
import { cookieService } from "../cookies/cookie.service.js";
import { environmentRepository } from "../environments/environment.repository.js";
import { environmentService } from "../environments/environment.service.js";
import { fileService } from "../files/file.service.js";
import { historyService } from "../history/history.service.js";
import { fingerprintKeyId, fingerprintOf } from "../history/fingerprint.js";
import { localRuntimeService } from "../local-runtime/local-runtime.service.js";
import { oauth2Service } from "../oauth/oauth2.service.js";
import { composeScriptResults, mergePostResponseResults, scriptService } from "../scripts/script-runner.js";
import { buildExecutionReceipt } from "../execution-intelligence/execution-receipt.js";
import { globalsService } from "../variables/globals.service.js";
import { copySession, sessionVariables, withSessionValues } from "../variables/session-variables.js";
import { operationRegistry } from "./active-registry.js";
import { digestAuthorization, selectDigestChallenge } from "./digest-auth.js";
import { performRequest } from "./http-transport.js";
import { captureBody } from "./response-capture.js";
import { buildResponseResult, redactText, truncateBodyForHistory } from "./response-normalizer.js";
import { compileRequest, redactUrl, resolveAuth, resolveAuthTemplates } from "./request-compiler.js";
import { createTargetPolicy } from "./target-policy.js";

export const INSTANCE_ID = randomUUID();

const OUTCOME_BY_KIND = {
	timeout: "timeout",
	cancelled: "cancelled",
	size_limit: "size_limit",
	decode_error: "decode_error",
	network_error: "network_error",
};
const RETENTION_MS = () => getConfig().execution.retentionDays * 24 * 60 * 60 * 1000;

function findRequest(collection, requestId) {
	return collection?.requests?.find((request) => request.id === requestId) ?? null;
}

const REQUIRED_INPUT = "[REQUIRED_INPUT]";
const VARIABLE_REFERENCE = /\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/;

// A literal credential never reaches storage; only variable references do. An empty
// optional field stays empty.
function sanitizeAuthForHistory(auth) {
	return mapCredentials(auth, (value, field) =>
		VARIABLE_REFERENCE.test(value) || (value === "" && auth.mode === "oauth2" && !credentialFields(auth).includes(field)) ? value : REQUIRED_INPUT,
	);
}

function sanitizeRequestForHistory(request) {
	if (!request) return request;
	return { ...request, auth: sanitizeAuthForHistory(request.auth) };
}

export function terminalResult(record) {
	return {
		executionId: record.executionId,
		outcome: record.outcome,
		effectCertainty: record.effectCertainty,
		executedUrl: record.snapshot?.executedUrl ?? null,
		response: record.response ?? null,
		error: record.error ?? null,
		persistence: record.persistence ?? { state: "saved" },
		startedAt: record.startedAt,
		finishedAt: record.finishedAt ?? null,
		request: record.request ?? null,
		snapshot: record.snapshot ?? null,
		compileTrace: record.compileTrace ?? [],
		warnings: record.warnings ?? [],
		receipt: record.receipt ?? null,
		scriptResults: record.snapshot?.scriptResults ?? null,
		historyId: record.executionId,
		visible: record.visible !== false,
		localAccess: record.snapshot?.localAccess === true,
	};
}

export function persistenceFrom(record) {
	if (record) return { state: "saved" };
	return {
		state: "unknown",
		warning: "The result was selected but its final record could not be confirmed within the finalization budget.",
	};
}

function raceBudget(promise, { deadlineAt, signal }) {
	const start = () => {
		if (signal?.aborted) return { state: "cancelled" };
		if (deadlineAt - Date.now() <= 0) return { state: "timeout" };
		return null;
	};
	const immediate = start();
	if (immediate) {
		// Nobody waits for this work now. A later failure must not become an
		// unhandled rejection, because that would stop the server.
		promise.catch(() => {});
		return Promise.resolve(immediate);
	}
	return new Promise((resolve) => {
		let done = false;
		const cleanup = () => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
		};
		const settle = (result) => {
			if (done) return;
			done = true;
			cleanup();
			resolve(result);
		};
		const timer = setTimeout(() => settle({ state: "timeout" }), Math.max(1, deadlineAt - Date.now()));
		const onAbort = () => settle({ state: "cancelled" });
		signal?.addEventListener("abort", onAbort, { once: true });
		promise.then(
			(value) => settle({ state: "ok", value }),
			(error) => settle({ state: "error", error }),
		);
	});
}

export function createExecutionService({
	registry = operationRegistry,
	transport = performRequest,
	policy = null,
	history = historyService,
	localRuntime = localRuntimeService,
	cookies = cookieService,
	collections = collectionRepository,
	environments = environmentRepository,
	environmentSecrets = environmentService,
	files = fileService,
	globals = globalsService,
	oauth = oauth2Service,
	sessions = sessionVariables,
} = {}) {
	const targetPolicy = policy ?? createTargetPolicy();

	// `workspaceId` (when supplied by the API layer) widens the collection lookup from
	// "owned by this profile" to "shared into this workspace", so a collaborator can
	// send a request that someone else authored. Execution records stay profile-scoped.
	async function resolveRequestContext(profileId, context, draftRequest, workspaceId = null) {
		if (context.collectionId && context.replayHistoryId)
			throw new AppError(400, "CONTEXT_CONFLICT", "Collection and history replay contexts cannot be combined.");
		if (context.replayHistoryId) {
			const record = await history.get(profileId, context.replayHistoryId);
			if (!record || record.expired)
				throw new AppError(404, "HISTORY_NOT_FOUND", "The requested history entry does not exist or has expired.");
			return {
				request: draftRequest ?? record.request,
				collection: record.snapshot?.collectionDefaults
					? {
							name: record.snapshot.collectionDefaults.name,
							variables: structuredClone(record.snapshot.collectionDefaults.variables ?? []),
							auth: structuredClone(record.snapshot.collectionDefaults.auth ?? { mode: "none" }),
						}
					: null,
				replay: record,
				source: { type: "history", historyId: context.replayHistoryId },
			};
		}
		if (!context.collectionId) return { request: draftRequest, collection: null, source: { type: "scratch" } };
		const collection =
			workspaceId && collections.findByIdInWorkspace
				? await collections.findByIdInWorkspace(context.collectionId, workspaceId)
				: await collections.findById(context.collectionId, profileId);
		if (!collection) throw new AppError(404, "COLLECTION_NOT_FOUND", "The requested collection does not exist.");
		if (context.collectionRevision !== undefined && context.collectionRevision !== collection.revision) {
			throw new AppError(
				409,
				"CONTEXT_CHANGED",
				"This collection changed after the request was loaded. Reload the collection and send again.",
			);
		}
		return {
			request: draftRequest ?? findRequest(collection, context.requestId),
			collection,
			source: {
				type: "collection",
				collectionId: String(collection._id),
				collectionRevision: collection.revision,
				name: collection.name,
				requestId: draftRequest?.id ?? context.requestId ?? null,
			},
		};
	}

	async function resolveEnvironment(profileId, environmentId, environmentRevision, workspaceId = null) {
		if (!environmentId) return { environment: null, source: null };
		const environment =
			workspaceId && environments.findByIdInWorkspace
				? await environments.findByIdInWorkspace(environmentId, workspaceId)
				: await environments.findById(environmentId, profileId);
		if (!environment) throw new AppError(404, "ENVIRONMENT_NOT_FOUND", "The requested environment does not exist.");
		if (environmentRevision !== undefined && environmentRevision !== environment.revision) {
			throw new AppError(
				409,
				"CONTEXT_CHANGED",
				"This environment changed after it was selected. Reload the environment and send again.",
			);
		}
		return {
			environment,
			source: { environmentId: String(environment._id), environmentRevision: environment.revision, name: environment.name },
		};
	}

	// Reads the server-side values of the secret references in these scopes. A later
	// scope wins, as in the compiler.
	function readSecrets(profileId, scopes) {
		const secrets = new Map();
		for (const variable of scopes.flatMap((scope) => scope?.variables ?? [])) {
			if (variable.enabled === false || variable.kind !== "secretRef" || !variable.alias) continue;
			const secret = environmentSecrets.resolveSecretAlias(profileId, variable.alias);
			if (secret) secrets.set(variable.key, secret);
		}
		return secrets;
	}

	// The auth definition of a request with every variable resolved, for the OAuth
	// sign-in flow. The result holds secrets and stays on the server.
	async function resolveRequestAuth(profileId, { request, context = {}, authOverride }, workspaceId = null) {
		const resolved = await resolveRequestContext(profileId, context, request, workspaceId);
		const { environment } = await resolveEnvironment(profileId, context.environmentId, undefined, workspaceId);
		const session = sessions.session({
			profileId,
			workspaceId,
			environmentId: context.environmentId ?? null,
			collectionId: context.collectionId ?? null,
		});
		const scopes = {
			globals: withSessionValues(await globals.forExecution(workspaceId), session.read("globals")),
			collection: withSessionValues(resolved.collection, session.read("collection")),
			environment: withSessionValues(environment, session.read("environment")),
		};
		const { auth } = resolveAuth({ request: resolved.request, collection: resolved.collection, authOverride });
		return resolveAuthTemplates({ auth, ...scopes, secrets: readSecrets(profileId, [scopes.globals, scopes.collection, scopes.environment]) });
	}

	async function send(profileId, input, internal = {}) {
		if (internal.rateLimit !== false) registry.rateLimit(profileId, "send");
		const { executionId, tabId, draftVersion, request, context = {}, authOverride } = input;
		// Collection-runner scope hook. `initial` is the lowest-precedence run input
		// layer; `writes` shadows persisted scopes for the whole run. Both stay in
		// memory: a run never mutates persisted collection or environment scopes.
		const runInitial = internal.runScope?.initial ?? null;
		const runWrites = internal.runScope?.writes ? new Map(internal.runScope.writes) : new Map();
		let postWrites = new Map();
		const exposeWrites = (payload) =>
			internal.runScope
				? {
						...payload,
						variableWrites: [...preScript.variables, ...postWrites].map(([key, value]) => ({ key, value })),
					}
				: payload;
		const timeoutMs = Math.min(
			Math.max(request?.settings?.timeoutMs ?? getConfig().execution.defaultTimeoutMs, getConfig().execution.minTimeoutMs),
			getConfig().execution.maxTimeoutMs,
		);

		const resolved = await resolveRequestContext(profileId, context, request, internal.workspaceId ?? null);
		const effectiveRequest = resolved.request;
		if (!effectiveRequest) throw new AppError(404, "REQUEST_NOT_FOUND", "The request to send does not exist in this collection.");
		const environment = await resolveEnvironment(
			profileId,
			context.environmentId,
			context.environmentRevision,
			internal.workspaceId ?? null,
		);

		// Session values are the values this person's scripts saved with
		// pm.environment.set. A run has its own copy. Every other internal send (repro,
		// rehearsal, contracts) starts without them, so its result does not depend on them.
		const session =
			internal.runScope?.session ??
			(internal.interactive
				? sessions.session({
						profileId,
						workspaceId: internal.workspaceId ?? null,
						environmentId: context.environmentId ?? null,
						collectionId: context.collectionId ?? null,
					})
				: copySession(null));
		const storedGlobals = await globals.forExecution(internal.workspaceId ?? null);
		const currentScopes = () => ({
			globals: withSessionValues(storedGlobals, session.read("globals")),
			collection: withSessionValues(resolved.collection, session.read("collection")),
			environment: withSessionValues(environment.environment, session.read("environment")),
		});
		const saveSessionWrites = (writes, warnings) => {
			for (const { scope, key, value } of writes ?? []) {
				if (!session.write(scope, key, value))
					warnings.push({ code: "SCRIPT_SESSION_FULL", message: `The value "${key}" was not kept: a scope holds at most 100 session values.` });
			}
		};

		const preScript = scriptService.runPreRequest({
			request: effectiveRequest,
			...currentScopes(),
			variables: runWrites,
			initialVariables: runInitial,
			info: internal.runScope?.info ?? null,
		});
		saveSessionWrites(preScript.scoped, preScript.warnings);
		const scopes = currentScopes();
		const workingRequest = preScript.request;
		const requestOverlay = new Map(runWrites);
		for (const [key, value] of preScript.variables) requestOverlay.set(key, value);
		const scriptWarnings = [...preScript.warnings];
		let scriptResults = preScript.phase ? composeScriptResults({ preRequest: preScript.phase }) : null;

		const fingerprint = fingerprintOf({
			request: effectiveRequest,
			authOverride: authOverride ?? null,
			context: {
				collectionId: context.collectionId ?? null,
				collectionRevision: context.collectionRevision ?? null,
				replayHistoryId: context.replayHistoryId ?? null,
				environmentId: context.environmentId ?? null,
				environmentRevision: context.environmentRevision ?? null,
			},
		});

		const existing = await history.get(profileId, executionId);
		if (existing?.expired) throw new AppError(410, "RESULT_REMOVED", "The stored result for this execution has expired.");
		if (existing) {
			if (existing.fingerprint !== fingerprint)
				throw new AppError(409, "EXECUTION_ID_CONFLICT", "This execution identifier is already used with different input.");
			if (existing.status === "running") throw new AppError(409, "EXECUTION_RUNNING", "This execution is already running.");
			if (existing.visible === false) throw new AppError(410, "RESULT_REMOVED", "The stored result for this execution was removed.");
			return exposeWrites({ ...terminalResult(existing), duplicate: true, tabId, draftVersion });
		}

		const controller = registry.reserve(profileId, executionId);
		const startedAt = new Date();
		const deadlineAt = Date.now() + timeoutMs;

		const snapshot = {
			displayUrl: workingRequest.urlTemplate,
			source: resolved.source,
			environment: environment.source,
			collectionDefaults: resolved.collection
				? {
						name: resolved.collection.name,
						variables: (resolved.collection.variables ?? []).map((variable) => ({
							id: variable.id,
							key: variable.key,
							kind: variable.kind,
							enabled: variable.enabled !== false,
							...(variable.kind === "plain" ? { value: variable.value ?? "" } : { alias: variable.alias }),
						})),
						auth: sanitizeAuthForHistory(resolved.collection.auth),
					}
				: null,
		};
		const receiptInput = ({ outcome, effectCertainty, compiled = null, target = null, response = null, error = null, finishedAt, warnings = [] }) =>
			buildExecutionReceipt({
				executionId,
				fingerprint,
				fingerprintKeyId: fingerprintKeyId(),
				startedAt,
				finishedAt,
				outcome,
				effectCertainty,
				request: sanitizeRequestForHistory(workingRequest),
				source: resolved.source,
				environment: environment.source,
				compiled,
				target,
				response,
				error,
				scriptResults,
				warnings,
			});

		try {
			await history.admit({
				ownerProfileId: profileId,
				executionId,
				fingerprint,
				fingerprintKeyId: fingerprintKeyId(),
				instanceId: INSTANCE_ID,
				status: "running",
				effectCertainty: "not_dispatched",
				persistence: { state: "saved" },
				visible: internal.visible !== false,
				request: sanitizeRequestForHistory(workingRequest),
				context: { tabId, draftVersion, source: resolved.source, environment: environment.source },
				snapshot,
				startedAt,
			});
		} catch (error) {
			registry.release(executionId);
			if (error?.code === 11000) {
				const winner = await history.get(profileId, executionId);
				if (winner?.status === "running") throw new AppError(409, "EXECUTION_RUNNING", "This execution is already running.");
				if (winner && winner.fingerprint !== fingerprint)
					throw new AppError(409, "EXECUTION_ID_CONFLICT", "This execution identifier is already used with different input.");
				if (winner) return exposeWrites({ ...terminalResult(winner), duplicate: true, tabId, draftVersion });
			}
			throw new AppError(503, "DATABASE_UNAVAILABLE", "The execution could not be recorded. Try again.");
		}

		const persist = async (update) => {
			const expiresAt = new Date(Date.now() + RETENTION_MS());
			let finalized = null;
			let watchdog;
			try {
				finalized = await Promise.race([
					history.finalize(profileId, executionId, { status: "terminal", finishedAt: new Date(), expiresAt, ...update }),
					new Promise((_, reject) => {
						watchdog = setTimeout(() => reject(new Error("finalize timeout")), getConfig().execution.finalizeTimeoutMs);
					}),
				]);
			} catch {
				finalized = null;
			} finally {
				// The watchdog must be cleared when finalize wins, otherwise its timer
				// keeps the event loop alive after the execution is done. In the CLI that
				// would delay process exit past the run's reported finish time.
				if (watchdog) clearTimeout(watchdog);
			}
			if (finalized) return { persistence: persistenceFrom(finalized), record: finalized };
			const current = await history.get(profileId, executionId).catch(() => null);
			if (current && current.status === "terminal") return { persistence: persistenceFrom(current), record: current };
			return { persistence: persistenceFrom(null), record: null };
		};

		const preDispatchFailure = async (outcome, code, message, details, compiledResult = null) => {
			const compileTrace = compiledResult?.trace ?? [];
			const warnings = [...(compiledResult?.warnings ?? []), ...scriptWarnings];
			const error = { code, message, details: details ?? null };
			const finishedAt = new Date();
			const receiptCompiled = compiledResult
				? { ...compiledResult, executedUrl: redactUrl(compiledResult.url, compiledResult.redaction) }
				: null;
			const receipt = receiptInput({
				outcome,
				effectCertainty: "not_dispatched",
				compiled: receiptCompiled,
				error,
				finishedAt,
				warnings,
			});
			const persistence = await persist({
				finishedAt,
				outcome,
				effectCertainty: "not_dispatched",
				response: null,
				error,
				persistence: { state: "saved" },
				compileTrace,
				warnings,
				receipt,
				"snapshot.scriptResults": scriptResults,
			});
			registry.release(executionId);
			if (persistence.record) return exposeWrites({ ...terminalResult(persistence.record), tabId, draftVersion });
			return exposeWrites({
				executionId,
				tabId,
				draftVersion,
				outcome,
				response: null,
				error,
				effectCertainty: "not_dispatched",
				persistence: persistence.persistence,
				historyId: executionId,
				startedAt,
				finishedAt,
				compileTrace,
				warnings,
				scriptResults,
				receipt,
			});
		};

		const semanticFailure = (code, message, details) =>
			preDispatchFailure("validation_error", code, message, details);

		const secrets = readSecrets(profileId, [scopes.globals, scopes.collection, scopes.environment]);
		const secretValues = [...secrets.values()];

		let compiled;
		try {
			const { auth } = resolveAuth({ request: workingRequest, collection: resolved.collection, authOverride });
			const compileInput = {
				request: workingRequest,
				...scopes,
				authOverride,
				secrets,
				variableOverlay: requestOverlay,
				variableBase: runInitial,
				files: await files.forBody(internal.workspaceId ?? null, workingRequest.body),
			};
			let accessToken = null;
			if (auth.mode === "oauth2") {
				// Compile once without a token: an invalid request must not start a token request.
				compileRequest(compileInput);
				const owner = { profileId, workspaceId: internal.workspaceId ?? null };
				const token = await raceBudget(
					oauth.accessToken(owner, resolveAuthTemplates({ auth, ...compileInput })),
					{ deadlineAt, signal: controller.signal },
				);
				if (token.state === "timeout")
					return preDispatchFailure("timeout", "TIMEOUT", "The OAuth token request used the whole time budget of this execution.");
				if (token.state === "cancelled") return preDispatchFailure("cancelled", "CANCELLED", "This execution was cancelled before dispatch.");
				if (token.state === "error") throw token.error;
				accessToken = token.value;
			}
			compiled = compileRequest({ ...compileInput, accessToken });
			compiled.redaction.values.push(...secretValues);
		} catch (error) {
			return semanticFailure(error.code ?? "VALIDATION_ERROR", error.message, error.details);
		}

		const executedUrl = redactUrl(compiled.url, compiled.redaction);

		const localSettings = await localRuntime.forExecution(profileId);

		const validation = await raceBudget(
			targetPolicy.validate(compiled.url, {
				allowLocalDemo: true,
				authoredUrl: compiled.authoredUrl,
				localRuntime: localSettings,
			}),
			{ deadlineAt, signal: controller.signal },
		);
		if (validation.state === "timeout")
			return preDispatchFailure("timeout", "TIMEOUT", "This execution exceeded its time budget before dispatch.", null, compiled);
		if (validation.state === "cancelled")
			return preDispatchFailure("cancelled", "CANCELLED", "This execution was cancelled before dispatch.", null, compiled);
		if (validation.state === "error")
			// The policy was evaluated and refused this target, so the passport must
			// record the blocked decision together with the compiled evidence.
			return preDispatchFailure(
				"validation_error",
				validation.error.code ?? "TARGET_INVALID",
				validation.error.message,
				validation.error.details,
				compiled,
			);
		const target = validation.value;
		const localAccess = target.local === true;

		const remainingBeforeDispatch = deadlineAt - Date.now();
		if (remainingBeforeDispatch <= 0)
			return preDispatchFailure("timeout", "TIMEOUT", "This execution exceeded its time budget before dispatch.", null, compiled);

		// The profile jar is applied after compilation and target validation so a
		// stored cookie can never change which target this execution reaches.
		const cookieApplication = await cookies.applyToRequest({
			profileId,
			url: compiled.url,
			headers: compiled.headers,
		});
		compiled.headers = cookieApplication.headers;
		compiled.warnings.push(...cookieApplication.warnings);
		compiled.redaction.values.push(...(cookieApplication.secretValues ?? []));

		let dispatchStarted = false;
		const dispatch = (headers) => transport({
			target,
			method: compiled.method,
			headers,
			body: compiled.body,
			timeoutMs: Math.max(1, deadlineAt - Date.now()),
			signal: controller.signal,
			limits: {
				captureBytes: LIMITS.captureBytes,
				decodedBytes: LIMITS.decodedBytes,
				responseHeaderBytes: LIMITS.responseHeaderBytes,
				responseHeaderPairs: LIMITS.responseHeaderPairs,
			},
			onDispatch: () => {
				dispatchStarted = true;
			},
		});
		let result = await dispatch(compiled.headers);
		if (compiled.digest && result.ok && result.state.status === 401) {
			// Digest needs the server's challenge first. The answer goes to the same
			// validated address, inside the same time budget.
			const challenge = selectDigestChallenge(result.state.headers);
			if (challenge) {
				const authorization = digestAuthorization({
					challenge,
					...compiled.digest,
					method: compiled.method,
					uri: target.pathAndQuery || "/",
					body: compiled.body,
				});
				compiled.headers = [...compiled.headers, { name: "Authorization", value: authorization }];
				// The hash alone is enough to guess the password offline, so an echoed copy is hidden too.
				compiled.redaction.values.push(authorization, authorization.match(/response="([0-9a-f]+)"/)[1]);
				result = await dispatch(compiled.headers);
			} else {
				compiled.warnings.push({
					code: "DIGEST_CHALLENGE_MISSING",
					message: "The server answered 401 but did not offer a Digest method that Tracer supports (MD5, SHA-256 or SHA-512/256).",
				});
			}
		}

		const effectCertainty = dispatchStarted ? "may_have_reached_target" : "not_dispatched";
		// Redirects are never followed automatically, so Set-Cookie on a 3xx response
		// is stored exactly like any other response and only used by later sends.
		const cookieCapture = await cookies.storeResponseCookies({
			profileId,
			url: compiled.url,
			responseHeaders: result.state?.headers ?? [],
		});
		let outcome = "response";
		let response = null;
		let errorPayload = null;
		if (!result.ok) {
			outcome = OUTCOME_BY_KIND[result.error.kind] ?? "network_error";
			errorPayload = { code: result.error.kind.toUpperCase(), message: result.error.message, details: result.error.details ?? null };
		} else {
			try {
				const capture = await captureBody({
					encoded: result.encoded,
					headers: result.state.headers,
					limits: { decodedBytes: LIMITS.decodedBytes },
					method: compiled.method,
					status: result.state.status,
					signal: controller.signal,
					deadlineAt,
				});
				response = buildResponseResult({ transport: result, capture, redaction: compiled.redaction, executedUrl, timeoutMs });
			} catch (error) {
				outcome = OUTCOME_BY_KIND[error?.kind] ?? "decode_error";
				errorPayload = {
					code: error?.kind ? error.kind.toUpperCase() : "DECODE_ERROR",
					message: error.message,
					details: error.details ?? null,
				};
			}
		}

		const postScript = response
			? scriptService.runPostResponse({
					request: workingRequest,
					response,
					...scopes,
					variables: requestOverlay,
					initialVariables: runInitial,
					info: internal.runScope?.info ?? null,
				})
			: scriptService.skippedPostResponse(workingRequest);
		postWrites = postScript.variables ?? new Map();
		saveSessionWrites(postScript.scoped, postScript.warnings);
		if (postScript.phase || postScript.tests.length) {
			scriptResults = mergePostResponseResults(scriptResults, postScript.phase, postScript.tests);
		}
		scriptWarnings.push(...postScript.warnings);

		const finishedAt = new Date();
		const warnings = [
			...(compiled.warnings ?? []),
			// The seeded demo target is a built-in exemption, not Local Runtime access.
			...(localAccess && target.demo !== true
				? [
						{
							code: "LOCAL_RUNTIME",
							message: `This request used Local Runtime access to ${target.originalHostname}.`,
						},
					]
				: []),
			...cookieCapture.warnings,
			...scriptWarnings,
			...(response?.warnings ?? []),
		];
		const persistedResponse = truncateBodyForHistory(response);
		const receiptCompiled = { ...compiled, executedUrl };
		const receipt = receiptInput({
			outcome,
			effectCertainty,
			compiled: receiptCompiled,
			target,
			response: persistedResponse,
			error: errorPayload,
			finishedAt,
			warnings,
		});
		const persistence = await persist({
			finishedAt,
			outcome,
			effectCertainty,
			response: persistedResponse,
			error: errorPayload,
			persistence: { state: "saved" },
			"snapshot.bytesSent": result.bytesSent ?? 0,
			"snapshot.executedUrl": executedUrl,
			...(localAccess ? { "snapshot.localAccess": true } : {}),
			"snapshot.effectiveAuth": compiled.authSource === "override" ? null : sanitizeAuthForHistory(compiled.authTemplate),
			"snapshot.requestHeaders": compiled.headers.map((header) => redactText(header.name, compiled.redaction.values)),
			"snapshot.scriptResults": scriptResults,
			compileTrace: compiled.trace,
			warnings,
			receipt,
		});
		registry.release(executionId);
		if (persistence.record) return exposeWrites({ ...terminalResult(persistence.record), tabId, draftVersion });
		return exposeWrites({
			executionId,
			tabId,
			draftVersion,
			outcome,
			effectCertainty,
			executedUrl,
			response,
			error: errorPayload,
			effectCertainty,
			persistence: persistence.persistence,
			historyId: executionId,
			startedAt,
			finishedAt,
			compileTrace: compiled.trace,
			warnings,
			localAccess,
			scriptResults,
			receipt,
		});
	}

	return {
		send,
		resolveRequestAuth,
		async status(profileId, executionId) {
			registry.rateLimit(profileId, "status");
			if (registry.isActive(profileId, executionId)) return { executionId, status: "running", effectCertainty: "may_have_reached_target" };
			let record = await history.get(profileId, executionId);
			if (record?.status === "running") {
				await history.reconcileStale();
				record = await history.get(profileId, executionId);
			}
			if (!record) throw new AppError(404, "EXECUTION_NOT_FOUND", "The requested execution does not exist.");
			if (record.expired || record.visible === false)
				throw new AppError(410, "RESULT_REMOVED", "The stored result for this execution is no longer available.");
			return { ...terminalResult(record), status: "terminal" };
		},
		async cancel(profileId, executionId) {
			if (registry.isActive(profileId, executionId)) {
				registry.requestCancel(profileId, executionId);
				return { executionId, status: "cancelling" };
			}
			const record = await history.get(profileId, executionId);
			if (!record) throw new AppError(404, "EXECUTION_NOT_FOUND", "The requested execution does not exist.");
			if (record.expired || record.visible === false)
				throw new AppError(410, "RESULT_REMOVED", "The stored result for this execution is no longer available.");
			if (record.status === "running") {
				await history.finalize(profileId, executionId, {
					status: "terminal",
					outcome: "interrupted",
					effectCertainty: "may_have_reached_target",
					finishedAt: new Date(),
					expiresAt: new Date(Date.now() + RETENTION_MS()),
					persistence: { state: "saved" },
				});
				const updated = await history.get(profileId, executionId);
				if (!updated) throw new AppError(404, "EXECUTION_NOT_FOUND", "The requested execution does not exist.");
				return { ...terminalResult(updated), status: "terminal" };
			}
			return { ...terminalResult(record), status: "terminal" };
		},
	};
}

export const executionService = createExecutionService();
