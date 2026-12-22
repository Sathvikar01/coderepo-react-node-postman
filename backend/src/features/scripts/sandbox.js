import { types } from "node:util";
import vm from "node:vm";
import { LIMITS, utf8Bytes } from "../../shared/utils/limits.js";
import { scanForbiddenTokens } from "./script-scanner.js";

export const SANDBOX_VERSION = "1.0";

const CONSOLE_LEVELS = new Set(["log", "info", "warn", "error", "debug"]);
const TEST_STATUSES = new Set(["passed", "failed"]);

const SANDBOX_LIMITS = Object.freeze({
	consoleEntries: LIMITS.scriptConsoleEntries,
	tests: LIMITS.scriptTests,
	mutations: LIMITS.scriptMutations,
	textFieldChars: LIMITS.scriptTextFieldBytes,
	timeoutMs: LIMITS.scriptTimeoutMs,
});

const HARDENING_SOURCE = `
	try { Object.getPrototypeOf(function () {}).constructor = undefined; } catch (e) {}
	try { Object.getPrototypeOf(async function () {}).constructor = undefined; } catch (e) {}
	try { Object.getPrototypeOf(async () => {}).constructor = undefined; } catch (e) {}
	try { Object.getPrototypeOf(function* () {}).constructor = undefined; } catch (e) {}
	try { Object.getPrototypeOf(async function* () {}).constructor = undefined; } catch (e) {}
	try {
		var asyncProto = Object.getPrototypeOf(async function () {});
		delete asyncProto.constructor;
	} catch (e) {}
	try {
		var generatorProto = Object.getPrototypeOf(function* () {});
		delete generatorProto.constructor;
	} catch (e) {}
	try {
		var asyncGeneratorProto = Object.getPrototypeOf(async function* () {});
		delete asyncGeneratorProto.constructor;
	} catch (e) {}
	var __freeze = Object.freeze;
	var __protos = [Object, Array, String, Number, Boolean, Symbol, BigInt, Date, RegExp, Error, TypeError, RangeError, SyntaxError, ReferenceError, EvalError, URIError, Map, Set, WeakMap, WeakSet, ArrayBuffer, DataView, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array];
	for (var __protoIndex = 0; __protoIndex < __protos.length; __protoIndex++) {
		try { __freeze(__protos[__protoIndex].prototype); } catch (e) {}
	}
	try { __freeze(Function.prototype); } catch (e) {}
	try { __freeze(Object.prototype); } catch (e) {}
	var __kill = ["Function", "eval", "WebAssembly", "process", "require", "module", "exports", "global", "Bun", "Deno", "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "Worker", "SharedWorker", "MessageChannel", "MessagePort", "BroadcastChannel", "setTimeout", "setInterval", "setImmediate", "clearTimeout", "clearInterval", "clearImmediate", "queueMicrotask", "requestAnimationFrame", "cancelAnimationFrame", "structuredClone", "navigator", "window", "document", "self", "importScripts", "Buffer", "Promise", "SharedArrayBuffer", "Atomics", "performance", "crypto", "print", "load", "quit", "exit"];
	for (var __killIndex = 0; __killIndex < __kill.length; __killIndex++) {
		try { delete globalThis[__kill[__killIndex]]; } catch (e) {}
	}
`;

const API_SOURCE = `
	var __logs = [];
	var __tests = [];
	var __variableWrites = [];
	var __headerMutations = [];
	var __failure = null;
	function __stringifyValue(value) {
		if (value === undefined || value === null) return "";
		if (typeof value === "string") return value;
		if (typeof value === "object") {
			try { return __stringify(value); } catch (e) { return "[unserializable]"; }
		}
		return String(value);
	}
	function __truncate(value) {
		var text = __stringifyValue(value);
		return text.length > __limits.textFieldChars ? text.slice(0, __limits.textFieldChars) : text;
	}
	function __describeError(error) {
		try {
			if (error && typeof error === "object" && error.__expectation === true) {
				return { code: "EXPECTATION_FAILED", message: String(error.message || "Assertion failed.") };
			}
			var message = error && error.message !== undefined ? String(error.message) : String(error);
			return { code: "SCRIPT_ERROR", message: message || "The script threw an error." };
		} catch (nested) {
			return { code: "SCRIPT_ERROR", message: "The script threw a value that cannot be shown." };
		}
	}
	function __consoleText(value) {
		if (value === undefined) return "undefined";
		if (value === null) return "null";
		return __stringifyValue(value);
	}
	function __pushLog(level, args) {
		if (__logs.length >= __limits.consoleEntries) return;
		var parts = [];
		for (var index = 0; index < args.length; index++) parts.push(__truncate(__consoleText(args[index])));
		__logs.push({ level: level, message: parts.join(" ") });
	}
	function __expectation(message) {
		var error = new Error(message);
		error.__expectation = true;
		return error;
	}
	function __display(value) {
		try {
			var text = __stringify(value);
			return text === undefined ? String(value) : text;
		} catch (e) {
			return String(value);
		}
	}
	function __deepEqual(left, right) {
		if (left === right) return true;
		if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
		var leftArray = Array.isArray(left);
		var rightArray = Array.isArray(right);
		if (leftArray !== rightArray) return false;
		var leftKeys = Object.keys(left);
		var rightKeys = Object.keys(right);
		if (leftKeys.length !== rightKeys.length) return false;
		for (var index = 0; index < leftKeys.length; index++) {
			if (!__hasOwn.call(right, leftKeys[index])) return false;
			if (!__deepEqual(left[leftKeys[index]], right[leftKeys[index]])) return false;
		}
		return true;
	}
	function __pathValue(target, path) {
		var parts = Array.isArray(path) ? path : String(path).split(".");
		var cursor = target;
		for (var index = 0; index < parts.length; index++) {
			if (cursor === null || cursor === undefined) return undefined;
			cursor = cursor[parts[index]];
		}
		return cursor;
	}
	function __matchers(actual) {
		function fail(message) {
			throw __expectation(message);
		}
		return {
			toBe: function (expected) {
				if (actual !== expected) fail("Expected " + __display(expected) + " but received " + __display(actual) + ".");
				return true;
			},
			toEqual: function (expected) {
				if (!__deepEqual(actual, expected)) fail("Expected " + __display(expected) + " but received " + __display(actual) + ".");
				return true;
			},
			toBeTruthy: function () {
				if (!actual) fail("Expected a truthy value but received " + __display(actual) + ".");
				return true;
			},
			toBeFalsy: function () {
				if (actual) fail("Expected a falsy value but received " + __display(actual) + ".");
				return true;
			},
			toBeDefined: function () {
				if (actual === undefined) fail("Expected a defined value.");
				return true;
			},
			toBeNull: function () {
				if (actual !== null) fail("Expected null but received " + __display(actual) + ".");
				return true;
			},
			toContain: function (expected) {
				var contained = typeof actual === "string" ? actual.indexOf(String(expected)) !== -1 : Array.isArray(actual) ? actual.indexOf(expected) !== -1 : false;
				if (!contained) fail("Expected " + __display(actual) + " to contain " + __display(expected) + ".");
				return true;
			},
			toBeGreaterThan: function (expected) {
				if (!(actual > expected)) fail("Expected " + __display(actual) + " to be greater than " + __display(expected) + ".");
				return true;
			},
			toBeLessThan: function (expected) {
				if (!(actual < expected)) fail("Expected " + __display(actual) + " to be less than " + __display(expected) + ".");
				return true;
			},
			toMatch: function (pattern) {
				var regex = pattern instanceof RegExp ? pattern : new RegExp(String(pattern));
				if (!regex.test(String(actual))) fail("Expected " + __display(actual) + " to match " + String(pattern) + ".");
				return true;
			},
			toHaveProperty: function (path, expected) {
				var value = __pathValue(actual, path);
				if (value === undefined) fail("Expected the value to have property " + __display(path) + ".");
				if (arguments.length > 1 && !__deepEqual(value, expected)) fail("Expected property " + __display(path) + " to equal " + __display(expected) + " but received " + __display(value) + ".");
				return true;
			},
		};
	}
	function __typeName(value) {
		if (value === null) return "null";
		if (Array.isArray(value)) return "array";
		if (value instanceof RegExp) return "regexp";
		if (value instanceof Date) return "date";
		return typeof value;
	}
	function __sizeOf(value) {
		if (typeof value === "string" || Array.isArray(value)) return value.length;
		if (value && typeof value === "object") return Object.keys(value).length;
		return null;
	}
	function __includes(actual, expected) {
		if (typeof actual === "string") return actual.indexOf(String(expected)) !== -1;
		if (Array.isArray(actual)) {
			for (var index = 0; index < actual.length; index++) if (actual[index] === expected) return true;
			return false;
		}
		if (actual && typeof actual === "object" && expected && typeof expected === "object") {
			var keys = Object.keys(expected);
			for (var keyIndex = 0; keyIndex < keys.length; keyIndex++) {
				if (!__hasOwn.call(actual, keys[keyIndex]) || !__deepEqual(actual[keys[keyIndex]], expected[keys[keyIndex]])) return false;
			}
			return true;
		}
		return false;
	}
	// The assertion chain of Postman: pm.expect(value).to.be.a("string"),
	// .to.not.equal(1), .to.have.property("id"). Each check returns the chain.
	function __chain(subject, note) {
		var state = { actual: subject, not: false, deep: false, response: subject !== null && subject === pmResponse };
		var chain = function () { return chain; };
		function check(passed, text) {
			var negated = state.not;
			state.not = false;
			if (Boolean(passed) !== negated) return chain;
			throw __expectation((note === undefined ? "" : __stringifyValue(note) + ": ") + "expected " + (state.response ? "the response" : __display(state.actual)) + " " + (negated ? "not " : "") + text + ".");
		}
		function getter(names, read) {
			for (var index = 0; index < names.length; index++) Object.defineProperty(chain, names[index], { configurable: true, get: read });
		}
		function method(names, run) {
			for (var index = 0; index < names.length; index++) Object.defineProperty(chain, names[index], { configurable: true, value: run });
		}
		getter(["to", "be", "been", "is", "that", "which", "and", "has", "have", "with", "at", "of", "same", "but", "does", "still"], function () { return chain; });
		getter(["not"], function () { state.not = !state.not; return chain; });
		getter(["deep"], function () { state.deep = true; return chain; });
		method(["equal", "equals", "eq"], function (expected) {
			return check(state.deep ? __deepEqual(state.actual, expected) : state.actual === expected, "to equal " + __display(expected));
		});
		method(["eql", "eqls"], function (expected) { return check(__deepEqual(state.actual, expected), "to deeply equal " + __display(expected)); });
		method(["a", "an"], function (type) {
			var name = String(type).toLowerCase();
			return check(__typeName(state.actual) === name, "to be a " + name);
		});
		method(["include", "includes", "contain", "contains", "string"], function (expected) { return check(__includes(state.actual, expected), "to include " + __display(expected)); });
		method(["match", "matches"], function (pattern) {
			return check((pattern instanceof RegExp ? pattern : new RegExp(String(pattern))).test(String(state.actual)), "to match " + String(pattern));
		});
		method(["above", "gt", "greaterThan"], function (limit) { return check(state.actual > limit, "to be above " + __display(limit)); });
		method(["least", "gte"], function (limit) { return check(state.actual >= limit, "to be at least " + __display(limit)); });
		method(["below", "lt", "lessThan"], function (limit) { return check(state.actual < limit, "to be below " + __display(limit)); });
		method(["most", "lte"], function (limit) { return check(state.actual <= limit, "to be at most " + __display(limit)); });
		method(["within"], function (low, high) { return check(state.actual >= low && state.actual <= high, "to be within " + __display(low) + " and " + __display(high)); });
		method(["oneOf"], function (list) { return check(Array.isArray(list) && list.indexOf(state.actual) !== -1, "to be one of " + __display(list)); });
		method(["lengthOf", "length"], function (size) { return check(__sizeOf(state.actual) === size, "to have length " + __display(size)); });
		method(["property"], function (name, expected) {
			var holder = state.actual;
			var present = holder !== null && holder !== undefined && __hasOwn.call(Object(holder), name);
			var value = present ? holder[name] : undefined;
			var passed = present && (arguments.length < 2 || (state.deep ? __deepEqual(value, expected) : value === expected));
			var negated = state.not;
			check(passed, "to have property " + __display(name) + (arguments.length > 1 ? " with value " + __display(expected) : ""));
			if (!negated) state.actual = value;
			return chain;
		});
		method(["keys", "key"], function (names) {
			var list = Array.isArray(names) ? names : Array.prototype.slice.call(arguments);
			var holder = state.actual && typeof state.actual === "object" ? state.actual : {};
			var passed = list.every(function (name) { return __hasOwn.call(holder, name); }) && Object.keys(holder).length === list.length;
			return check(passed, "to have the keys " + __display(list));
		});
		method(["members"], function (list) {
			var actual = Array.isArray(state.actual) ? state.actual.slice() : null;
			var passed = actual !== null && Array.isArray(list) && actual.length === list.length && list.every(function (item) {
				for (var index = 0; index < actual.length; index++) if (__deepEqual(actual[index], item)) { actual.splice(index, 1); return true; }
				return false;
			});
			return check(passed, "to have the members " + __display(list));
		});
		method(["throw"], function () {
			var threw = false;
			try { state.actual(); } catch (error) { threw = true; }
			return check(threw, "to throw");
		});
		getter(["ok"], function () { return state.response ? check(pmResponse.code >= 200 && pmResponse.code < 300, "to be ok") : check(state.actual, "to be truthy"); });
		getter(["true"], function () { return check(state.actual === true, "to be true"); });
		getter(["false"], function () { return check(state.actual === false, "to be false"); });
		getter(["null"], function () { return check(state.actual === null, "to be null"); });
		getter(["undefined"], function () { return check(state.actual === undefined, "to be undefined"); });
		getter(["NaN"], function () { return check(state.actual !== state.actual, "to be NaN"); });
		getter(["exist"], function () { return check(state.actual !== null && state.actual !== undefined, "to exist"); });
		getter(["empty"], function () { return check(__sizeOf(state.actual) === 0, "to be empty"); });
		if (state.response) {
			var statusGroup = function (names, low, high, text) { getter(names, function () { return check(pmResponse.code >= low && pmResponse.code <= high, text); }); };
			statusGroup(["success"], 200, 299, "to have a 2xx status");
			statusGroup(["info"], 100, 199, "to have a 1xx status");
			statusGroup(["redirection"], 300, 399, "to have a 3xx status");
			statusGroup(["clientError"], 400, 499, "to have a 4xx status");
			statusGroup(["serverError"], 500, 599, "to have a 5xx status");
			statusGroup(["error"], 400, 599, "to have an error status");
			statusGroup(["accepted"], 202, 202, "to have status 202");
			statusGroup(["badRequest"], 400, 400, "to have status 400");
			statusGroup(["unauthorized"], 401, 401, "to have status 401");
			statusGroup(["forbidden"], 403, 403, "to have status 403");
			statusGroup(["notFound"], 404, 404, "to have status 404");
			statusGroup(["rateLimited"], 429, 429, "to have status 429");
			getter(["json"], function () {
				var passed = true;
				try { pmResponse.json(); } catch (error) { passed = false; }
				return check(passed, "to have a JSON body");
			});
			method(["status"], function (expected) {
				var passed = typeof expected === "number" ? pmResponse.code === expected : pmResponse.statusText === expected;
				return check(passed, "to have status " + __display(expected) + " but received " + pmResponse.code + (pmResponse.statusText ? " " + pmResponse.statusText : ""));
			});
			method(["header"], function (name, expected) {
				var value = pmResponse.headers.get(name);
				return check(value !== null && (arguments.length < 2 || value === expected), "to have the header " + __display(name) + (arguments.length > 1 ? " with value " + __display(expected) : ""));
			});
			method(["body"], function (expected) {
				return check(arguments.length === 0 ? pmResponse.text() !== "" : pmResponse.text() === __stringifyValue(expected), "to have the expected body");
			});
			method(["jsonBody"], function (path, expected) {
				var body;
				try { body = pmResponse.json(); } catch (error) { return check(false, "to have a JSON body"); }
				if (arguments.length === 0) return check(true, "to have a JSON body");
				if (path && typeof path === "object") return check(__deepEqual(body, path), "to have the expected JSON body");
				var value = __pathValue(body, path);
				return check(value !== undefined && (arguments.length < 2 || __deepEqual(value, expected)), "to have the JSON value " + __display(path) + (arguments.length > 1 ? " equal to " + __display(expected) : ""));
			});
		}
		return chain;
	}
	// The matchers (toBe, toEqual) and the chain (to.equal) work on the same value.
	function __expect(value, note) {
		var chain = __chain(value, note);
		var matchers = __matchers(value);
		var names = Object.keys(matchers);
		for (var index = 0; index < names.length; index++) Object.defineProperty(chain, names[index], { value: matchers[names[index]] });
		return chain;
	}
	__expect.fail = function (message) { throw __expectation(message === undefined ? "The script failed this check." : __stringifyValue(message)); };
	__registerTest.skip = function (name) {
		__pushLog("info", ["Skipped test: " + __stringifyValue(name)]);
	};
	function __registerTest(name, callback) {
		var record = { name: __truncate(name), status: "passed", message: null };
		if (typeof callback !== "function") {
			record.status = "failed";
			record.message = "pm.test requires a callback function.";
		} else {
			try {
				var result = callback();
				if (result && typeof result.then === "function") {
					record.status = "failed";
					record.message = "Async tests are not supported by this sandbox.";
				}
			} catch (error) {
				record.status = "failed";
				record.message = __truncate(error && error.message !== undefined ? error.message : error);
			}
		}
		if (__tests.length < __limits.tests) __tests.push(record);
	}
	function __headerName(input) {
		if (typeof input === "string") return input;
		if (input && typeof input === "object") {
			if (input.name !== undefined) return String(input.name);
			if (input.key !== undefined) return String(input.key);
		}
		return "";
	}
	function __headerValue(input, explicit) {
		if (explicit !== undefined) return explicit;
		if (input && typeof input === "object" && input.value !== undefined) return input.value;
		return "";
	}
	function __pushHeaderMutation(mutation) {
		if (__input.phase !== "prerequest") throw new Error("Request headers can only be changed in a pre-request script.");
		if (__headerMutations.length >= __limits.mutations) throw new Error("The script exceeded the header mutation limit.");
		__headerMutations.push(mutation);
	}
	var __requestHeaders = (__input.request.headers || []).map(function (header) {
		return { name: String(header.name), value: String(header.value) };
	});
	var pmRequestHeaders = {
		get: function (name) {
			var lower = String(name).toLowerCase();
			for (var index = 0; index < __requestHeaders.length; index++) {
				if (__requestHeaders[index].name.toLowerCase() === lower) return __requestHeaders[index].value;
			}
			return null;
		},
		has: function (name) { return pmRequestHeaders.get(name) !== null; },
		all: function () {
			return __requestHeaders.map(function (header) {
				return { name: header.name, key: header.name, value: header.value };
			});
		},
		add: function (name, value) {
			__pushHeaderMutation({ op: "set", name: __truncate(__headerName(name)), value: __truncate(__headerValue(name, value)) });
		},
		upsert: function (name, value) {
			__pushHeaderMutation({ op: "set", name: __truncate(__headerName(name)), value: __truncate(__headerValue(name, value)) });
		},
		remove: function (name) {
			__pushHeaderMutation({ op: "remove", name: __truncate(__headerName(name)), value: "" });
		},
	};
	var pmRequest = { headers: pmRequestHeaders };
	try {
		Object.defineProperty(pmRequest, "method", {
			enumerable: true,
			get: function () { return __input.request.method; },
			set: function () { throw new Error("Scripts cannot change the request method."); },
		});
		Object.defineProperty(pmRequest, "url", {
			enumerable: true,
			get: function () { return __input.request.url; },
			set: function () { throw new Error("Scripts cannot change the request URL."); },
		});
		Object.defineProperty(pmRequest, "body", {
			enumerable: true,
			get: function () { return __input.request.body || { mode: "none", raw: "" }; },
			set: function () { throw new Error("Scripts cannot change the request body. Put a {{variable}} in the body and set it with pm.variables.set()."); },
		});
	} catch (e) {}
	function __readOnlyScope(store) {
		return {
			has: function (name) { return __hasOwn.call(store, String(name)); },
			get: function (name) {
				var key = String(name);
				return __hasOwn.call(store, key) ? store[key] : undefined;
			},
			toObject: function () {
				var copy = {};
				var keys = Object.keys(store);
				for (var index = 0; index < keys.length; index++) copy[keys[index]] = store[keys[index]];
				return copy;
			},
		};
	}
	var __variables = __input.variables;
	var __locals = {};
	(__input.localKeys || []).forEach(function (key) { __locals[key] = true; });
	function __write(entry) {
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry.key)) throw new Error("Variable names start with a letter or underscore and contain letters, digits, or underscores.");
		if (__variableWrites.length >= __limits.mutations) throw new Error("The script exceeded the variable mutation limit.");
		__variableWrites.push(entry);
	}
	// Precedence, highest to lowest: pm.variables, environment, collection, run input, globals.
	var __stores = [__input.environment || {}, __input.collection || {}, __input.initial || {}, __input.globals || {}];
	function __refresh(key) {
		if (__hasOwn.call(__locals, key)) return;
		for (var index = 0; index < __stores.length; index++) {
			if (__hasOwn.call(__stores[index], key)) { __variables[key] = __stores[index][key]; return; }
		}
		delete __variables[key];
	}
	function __writableScope(store, name, unavailable) {
		var scope = __readOnlyScope(store);
		scope.set = function (key, value) {
			if (unavailable) throw new Error(unavailable);
			var entry = { op: "set", scope: name, key: String(key), value: __stringifyValue(value) };
			__write(entry);
			store[entry.key] = entry.value;
			__refresh(entry.key);
		};
		scope.unset = function (key) {
			if (unavailable) throw new Error(unavailable);
			var entry = { op: "unset", scope: name, key: String(key), value: "" };
			__write(entry);
			delete store[entry.key];
			__refresh(entry.key);
		};
		return scope;
	}
	var pmVariables = {
		has: function (name) { return __hasOwn.call(__variables, String(name)); },
		get: function (name) {
			var key = String(name);
			return __hasOwn.call(__variables, key) ? __variables[key] : undefined;
		},
		set: function (name, value) {
			var entry = { op: "set", scope: "local", key: String(name), value: __stringifyValue(value) };
			__write(entry);
			__locals[entry.key] = true;
			__variables[entry.key] = entry.value;
		},
		unset: function (name) {
			var entry = { op: "unset", scope: "local", key: String(name), value: "" };
			__write(entry);
			__locals[entry.key] = true;
			delete __variables[entry.key];
		},
		toObject: __readOnlyScope(__variables).toObject,
		replaceIn: function (template) {
			return __stringifyValue(template).replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, function (match, name) {
				return __hasOwn.call(__variables, name) ? __variables[name] : match;
			});
		},
	};
	var pmEnvironment = __writableScope(__stores[0], "environment", __input.environmentName === null ? "Select an environment first, or use pm.globals.set()." : null);
	pmEnvironment.name = __input.environmentName;
	var pmCollection = __writableScope(__stores[1], "collection", __input.hasCollection ? null : "pm.collectionVariables.set() needs a request that is saved in a collection.");
	var pmGlobals = __writableScope(__stores[3], "globals", null);
	function __unsupported(name, reason) {
		return function () { throw new Error(name + " is not available in Tracer. " + reason); };
	}
	var pmResponse = null;
	if (__input.response) {
		var __responseBody = __input.response.body;
		var __responseHeaders = __input.response.headers || [];
		pmResponse = {
			code: __input.response.status,
			status: __input.response.status,
			statusText: __input.response.statusText,
			headers: {
				get: function (name) {
					var lower = String(name).toLowerCase();
					for (var index = 0; index < __responseHeaders.length; index++) {
						if (String(__responseHeaders[index].name).toLowerCase() === lower) return __responseHeaders[index].value;
					}
					return null;
				},
				has: function (name) { return pmResponse.headers.get(name) !== null; },
				all: function () {
					return __responseHeaders.map(function (header) {
						return { name: header.name, key: header.name, value: header.value };
					});
				},
			},
			responseTime: __input.response.responseTime,
			responseSize: __input.response.responseSize,
			reason: function () { return __input.response.statusText; },
			text: function () {
				return __responseBody === null || __responseBody === undefined ? "" : __responseBody;
			},
			json: function () {
				if (__responseBody === null || __responseBody === undefined || __responseBody === "") throw new Error("The response body is empty.");
				return __parse(__responseBody);
			},
			truncated: Boolean(__input.response.truncated),
			binary: Boolean(__input.response.binary),
		};
		Object.defineProperty(pmResponse, "to", { get: function () { return __chain(pmResponse).to; } });
	}
	var __console = {
		log: function () { __pushLog("log", arguments); },
		info: function () { __pushLog("info", arguments); },
		warn: function () { __pushLog("warn", arguments); },
		error: function () { __pushLog("error", arguments); },
		debug: function () { __pushLog("debug", arguments); },
	};
	try {
		Object.defineProperty(globalThis, "console", { value: __console, writable: false, enumerable: false, configurable: false });
	} catch (e) {
		try { globalThis.console = __console; } catch (e2) {}
	}
	var pm = {
		phase: __input.phase,
		variables: pmVariables,
		info: __input.info,
		environment: pmEnvironment,
		collection: pmCollection,
		collectionVariables: pmCollection,
		globals: pmGlobals,
		iterationData: __readOnlyScope(__input.iterationData || {}),
		sendRequest: __unsupported("pm.sendRequest", "Scripts cannot open network connections. Use a separate request in the collection runner."),
		execution: { setNextRequest: __unsupported("pm.execution.setNextRequest", "The collection runner always uses the saved order.") },
		request: pmRequest,
		response: pmResponse,
		console: __console,
		expect: __expect,
		test: __registerTest,
	};
	var postman = { setNextRequest: pm.execution.setNextRequest, setEnvironmentVariable: pmEnvironment.set, getEnvironmentVariable: pmEnvironment.get, clearEnvironmentVariable: pmEnvironment.unset, setGlobalVariable: pmGlobals.set, getGlobalVariable: pmGlobals.get, clearGlobalVariable: pmGlobals.unset };
	var __alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
	function btoa(value) {
		var text = String(value);
		var output = "";
		for (var index = 0; index < text.length; index += 3) {
			var a = text.charCodeAt(index);
			var b = text.charCodeAt(index + 1);
			var c = text.charCodeAt(index + 2);
			if (a > 255 || b > 255 || c > 255) throw new Error("btoa() accepts only characters from 0 to 255.");
			output += __alphabet[a >> 2] + __alphabet[((a & 3) << 4) | (b >> 4)] + (b !== b ? "=" : __alphabet[((b & 15) << 2) | (c >> 6)]) + (c !== c ? "=" : __alphabet[c & 63]);
		}
		return output;
	}
	function atob(value) {
		var text = String(value).replace(/[\s=]/g, "");
		if (/[^A-Za-z0-9+/]/.test(text) || text.length % 4 === 1) throw new Error("atob() needs valid Base64 text.");
		var output = "";
		var bits = 0;
		var buffer = 0;
		for (var index = 0; index < text.length; index++) {
			buffer = ((buffer << 6) | __alphabet.indexOf(text[index])) & 0xffffff;
			bits += 6;
			if (bits >= 8) { bits -= 8; output += String.fromCharCode((buffer >> bits) & 255); }
		}
		return output;
	}
`;

function buildSource(source, input) {
	const payload = JSON.stringify({ ...input, limits: SANDBOX_LIMITS });
	return [
		"(function () {",
		'"use strict";',
		"var __stringify = JSON.stringify;",
		"var __parse = JSON.parse;",
		"var __hasOwn = Object.prototype.hasOwnProperty;",
		HARDENING_SOURCE,
		`var __input = __parse(${JSON.stringify(payload)});`,
		"var __limits = __input.limits;",
		API_SOURCE,
		"try {",
		"(function () {",
		String(source ?? ""),
		"}).call(undefined);",
		"} catch (__error) { __failure = __describeError(__error); }",
		"return __stringify({ console: __logs, tests: __tests, variables: __variableWrites, headers: __headerMutations, error: __failure });",
		"})()",
	].join("\n");
}

function trimText(value, maxBytes) {
	const text = typeof value === "string" ? value : "";
	if (utf8Bytes(text) <= maxBytes) return text;
	return text.slice(0, maxBytes);
}

export function normalizeSandboxOutput(value) {
	const output = { console: [], tests: [], variables: [], headers: [] };
	if (!value || typeof value !== "object") return output;
	if (Array.isArray(value.console)) {
		for (const entry of value.console.slice(0, LIMITS.scriptConsoleEntries)) {
			if (!entry || typeof entry !== "object") continue;
			const level = CONSOLE_LEVELS.has(entry.level) ? entry.level : "log";
			output.console.push({ level, message: trimText(entry.message, LIMITS.scriptTextFieldBytes) });
		}
	}
	if (Array.isArray(value.tests)) {
		for (const entry of value.tests.slice(0, LIMITS.scriptTests)) {
			if (!entry || typeof entry !== "object") continue;
			const status = TEST_STATUSES.has(entry.status) ? entry.status : "failed";
			output.tests.push({
				name: trimText(entry.name, 200),
				status,
				message: entry.message === null || entry.message === undefined ? null : trimText(entry.message, LIMITS.scriptTextFieldBytes),
			});
		}
	}
	if (Array.isArray(value.variables)) {
		for (const entry of value.variables.slice(0, LIMITS.scriptMutations)) {
			if (!entry || typeof entry !== "object") continue;
			const op = entry.op === "unset" ? "unset" : "set";
			const scope = ["environment", "globals", "collection"].includes(entry.scope) ? { scope: entry.scope } : {};
			output.variables.push({ op, key: trimText(entry.key, 128), value: trimText(entry.value, LIMITS.variableValueBytes), ...scope });
		}
	}
	if (Array.isArray(value.headers)) {
		for (const entry of value.headers.slice(0, LIMITS.scriptMutations)) {
			if (!entry || typeof entry !== "object") continue;
			const op = entry.op === "remove" ? "remove" : "set";
			output.headers.push({ op, name: trimText(entry.name, 512), value: trimText(entry.value, LIMITS.rowValueBytes) });
		}
	}
	return output;
}

// True for an error of this process, for example a timeout. It runs no code of the
// thrown value: `instanceof` would, when a proxy is in the prototype chain.
function isHostError(value) {
	for (let step = value; step !== null && typeof step === "object"; step = Object.getPrototypeOf(step)) {
		if (types.isProxy(step)) return false;
		if (step === Error.prototype) return true;
	}
	return false;
}

const DESCRIBE_TIMEOUT_MS = 50;
const DESCRIBE_THROWN = `(function () {
	var error = thrown;
	return JSON.stringify([String(error && error.name), String(error && error.message !== undefined ? error.message : error)]);
})()`;

// A script can throw an object whose properties run code or throw again. It is read in
// a new VM context, under a short time limit, and only text comes back.
function describeThrown(error) {
	if (isHostError(error)) return { name: error.name, code: error.code, message: String(error.message) };
	try {
		const context = vm.createContext(Object.assign(Object.create(null), { thrown: error }), { codeGeneration: { strings: false, wasm: false } });
		const [name, message] = JSON.parse(vm.runInContext(DESCRIBE_THROWN, context, { timeout: DESCRIBE_TIMEOUT_MS }));
		return { name, message };
	} catch {
		return { message: "The script threw a value that cannot be shown." };
	}
}

export function classifySandboxError(error) {
	const { name, code, message } = describeThrown(error);
	if (code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(message)) {
		return { code: "SCRIPT_TIMEOUT", message: `The script exceeded its ${SANDBOX_LIMITS.timeoutMs} ms execution budget.` };
	}
	if (name === "SyntaxError") {
		return { code: "SCRIPT_SYNTAX_ERROR", message: `The script could not be compiled: ${message}` };
	}
	return { code: "SCRIPT_ERROR", message };
}

export function runSandboxedScript({ source, phase, input }) {
	const text = String(source ?? "");
	if (!text.trim()) return { ok: true, error: null, output: normalizeSandboxOutput(null) };
	if (utf8Bytes(text) > LIMITS.scriptSourceBytes) {
		return {
			ok: false,
			error: { code: "SCRIPT_TOO_LARGE", message: `Scripts are limited to ${Math.round(LIMITS.scriptSourceBytes / 1024)} KiB.` },
		};
	}
	const forbidden = scanForbiddenTokens(text);
	if (forbidden) {
		return {
			ok: false,
			error: {
				code: "SCRIPT_FORBIDDEN_API",
				message: `The sandbox does not allow "${forbidden.token}" (line ${forbidden.line}).`,
				details: { token: forbidden.token, line: forbidden.line },
			},
		};
	}
	let raw;
	try {
		const context = vm.createContext(Object.create(null), { name: `tracer-script-${phase}`, codeGeneration: { strings: false, wasm: false } });
		raw = vm.runInContext(buildSource(text, input), context, {
			timeout: SANDBOX_LIMITS.timeoutMs,
			filename: `tracer-script-${phase}.js`,
			displayErrors: true,
		});
	} catch (error) {
		return { ok: false, error: classifySandboxError(error) };
	}
	if (typeof raw !== "string" || utf8Bytes(raw) > LIMITS.scriptOutputBytes) {
		return { ok: false, error: { code: "SCRIPT_OUTPUT_LIMIT", message: "The script produced more output than the sandbox allows." } };
	}
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { ok: false, error: { code: "SANDBOX_CRASH", message: "The script runtime ended unexpectedly and its changes were discarded." } };
	}
	const output = normalizeSandboxOutput(parsed);
	const error = parsed?.error && typeof parsed.error === "object" ? { code: String(parsed.error.code ?? "SCRIPT_ERROR"), message: trimText(parsed.error.message, LIMITS.scriptTextFieldBytes) } : null;
	return { ok: true, error, output };
}

export { SANDBOX_LIMITS };
