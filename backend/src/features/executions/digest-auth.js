import { createHash, randomBytes } from "node:crypto";

// Strongest first (RFC 7616).
const ALGORITHMS = [
	["SHA-512-256", "sha512-256"],
	["SHA-256", "sha256"],
	["MD5", "md5"],
];
const PARAMETER = /([A-Za-z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,"]+))/g;

const quote = (value) => `"${String(value).replace(/["\\]/g, "\\$&")}"`;
// A quoted value can hold ", Digest ", so the strings are hidden before the split.
const CHALLENGE_START = /(?:^|,)\s*Digest\s+/gi;

function parseChallenges(value) {
	const masked = String(value ?? "").replace(/"(?:[^"\\]|\\.)*"/g, (text) => "_".repeat(text.length));
	const starts = [...masked.matchAll(CHALLENGE_START)].map((match) => match.index + match[0].length);
	return starts.map((start, index) => {
		const parameters = {};
		// A parameter of a later scheme cannot replace one that was read already.
		for (const match of value.slice(start, starts[index + 1]).matchAll(PARAMETER)) {
			parameters[match[1].toLowerCase()] ??= match[2] === undefined ? match[3] : match[2].replace(/\\(.)/g, "$1");
		}
		return parameters;
	});
}

/** Picks the strongest Digest challenge this client can answer, or null. */
export function selectDigestChallenge(headers) {
	const challenges = (headers ?? [])
		.filter((header) => header.name.toLowerCase() === "www-authenticate")
		.flatMap((header) => parseChallenges(header.value))
		.filter((challenge) => challenge.nonce && challenge.realm !== undefined);
	for (const [name, hash] of ALGORITHMS) {
		for (const challenge of challenges) {
			const algorithm = (challenge.algorithm ?? "MD5").toUpperCase();
			if (algorithm !== name && algorithm !== `${name}-SESS`) continue;
			const offered = (challenge.qop ?? "").split(",").map((item) => item.trim().toLowerCase());
			const qop = !challenge.qop ? null : offered.includes("auth") ? "auth" : offered.includes("auth-int") ? "auth-int" : undefined;
			if (qop === undefined) continue;
			return { ...challenge, hash, session: algorithm.endsWith("-SESS"), qop };
		}
	}
	return null;
}

/** The Authorization header value that answers a challenge. */
export function digestAuthorization({ challenge, username, password, method, uri, body = null, cnonce = randomBytes(16).toString("hex") }) {
	const digest = (value) => createHash(challenge.hash).update(value).digest("hex");
	const nc = "00000001";
	let ha1 = digest(`${username}:${challenge.realm}:${password}`);
	if (challenge.session) ha1 = digest(`${ha1}:${challenge.nonce}:${cnonce}`);
	const ha2 = digest(challenge.qop === "auth-int" ? `${method}:${uri}:${digest(body ?? "")}` : `${method}:${uri}`);
	const response = challenge.qop
		? digest(`${ha1}:${challenge.nonce}:${nc}:${cnonce}:${challenge.qop}:${ha2}`)
		: digest(`${ha1}:${challenge.nonce}:${ha2}`);
	return `Digest ${[
		`username=${quote(username)}`,
		`realm=${quote(challenge.realm)}`,
		`nonce=${quote(challenge.nonce)}`,
		`uri=${quote(uri)}`,
		`response="${response}"`,
		...(challenge.algorithm ? [`algorithm=${challenge.algorithm}`] : []),
		...(challenge.opaque !== undefined ? [`opaque=${quote(challenge.opaque)}`] : []),
		...(challenge.qop ? [`qop=${challenge.qop}`, `nc=${nc}`, `cnonce="${cnonce}"`] : challenge.session ? [`cnonce="${cnonce}"`] : []),
	].join(", ")}`;
}
