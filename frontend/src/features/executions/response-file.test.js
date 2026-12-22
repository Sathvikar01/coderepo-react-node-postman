import { describe, expect, test } from "bun:test";
import { imageSource, previewKind } from "./html-preview.js";
import { downloadProblem, responseBytes, responseFileName } from "./response-file.js";

const response = (mediaType, { url = "https://api.test/orders", disposition } = {}) => ({
	executedUrl: url,
	headers: disposition ? [{ name: "Content-Disposition", value: disposition }] : [],
	body: { encoding: "utf8", value: "x", mediaType },
});

describe("file name of a response", () => {
	test("uses the address and the media type", () => {
		expect(responseFileName(response("application/json; charset=utf-8"))).toBe("orders.json");
		expect(responseFileName(response("image/png", { url: "https://api.test/logo.png?size=2" }))).toBe("logo.png");
		expect(responseFileName(response("", { url: "https://api.test/" }))).toBe("response.bin");
		expect(responseFileName({ body: { mediaType: "image/jpeg" } })).toBe("response.jpg");
	});

	test("prefers the name that the server gives, and makes it safe", () => {
		expect(responseFileName(response("text/csv", { disposition: 'attachment; filename="sales 2026.csv"' }))).toBe("sales 2026.csv");
		expect(responseFileName(response("text/csv", { disposition: "attachment; filename*=UTF-8''caf%C3%A9.csv; filename=x.csv" }))).toBe("café.csv");
		expect(responseFileName(response("text/csv", { disposition: 'attachment; filename="../../.bashrc"' }))).toBe("bashrc");
		expect(responseFileName(response("text/csv", { disposition: 'attachment; filename="a:b|c\u0000.csv"' }))).toBe("a_b_c_.csv");
	});
});

describe("body data", () => {
	test("decodes binary bodies and keeps text as it is", () => {
		expect([...responseBytes({ encoding: "base64", value: "AP8Q" })]).toEqual([0, 255, 16]);
		expect(new TextDecoder().decode(responseBytes({ encoding: "utf8", value: "é" }))).toBe("é");
	});

	test("refuses a body that is not complete", () => {
		expect(downloadProblem({ value: "" })).toContain("no body");
		expect(downloadProblem({ value: "x", truncated: true })).toContain("only a part");
		expect(downloadProblem({ value: "x" })).toBeNull();
	});

	test("previews complete HTML and raster images only", () => {
		expect(previewKind({ encoding: "utf8", value: "<p>", mediaType: "text/html" })).toBe("html");
		expect(previewKind({ encoding: "utf8", value: "<p>", mediaType: "text/html", truncated: true })).toBeNull();
		expect(previewKind({ encoding: "base64", value: "AA==", mediaType: "image/png" })).toBe("image");
		expect(previewKind({ encoding: "base64", value: "AA==", mediaType: "image/svg+xml" })).toBeNull();
		expect(previewKind({ encoding: "utf8", value: "{}", mediaType: "application/json" })).toBeNull();
		expect(imageSource({ value: "AA==", mediaType: "image/png; x=1" })).toBe("data:image/png;base64,AA==");
	});
});
