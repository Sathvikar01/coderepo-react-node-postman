import express, { Router } from "express";
import { digestExample, graphqlExample, oauthAuthorize, oauthExample, oauthToken, uploadExample } from "./demo-protocols.js";
import {
	authExample,
	compressedExample,
	cookieEcho,
	createOrder,
	datasetTokens,
	deleteOrder,
	echo,
	exampleDelay,
	exampleEcho,
	exampleEmpty,
	exampleHtml,
	exampleInvalidJson,
	exampleStatus,
	exampleText,
	exampleXml,
	formatSamples,
	getOrder,
	gzip,
	listOrders,
	setCookies,
	slow,
	statusCode,
	updateOrder,
} from "./demo.controller.js";

export const demoRouter = Router();
demoRouter.get("/v1/tokens", datasetTokens);
demoRouter.get("/v1/auth/digest", digestExample);
demoRouter.get("/v1/auth/oauth", oauthExample);
demoRouter.get("/v1/auth/:kind", authExample);
demoRouter.get("/v1/oauth/authorize", oauthAuthorize);
demoRouter.post("/v1/oauth/token", express.urlencoded({ extended: false, limit: "16kb" }), oauthToken);
demoRouter.post("/v1/examples/upload", express.raw({ type: () => true, limit: "10mb" }), uploadExample);
demoRouter.post("/v1/graphql", graphqlExample);
demoRouter.all("/v1/examples/echo", exampleEcho);
demoRouter.get("/v1/examples/status/:code", exampleStatus);
demoRouter.get("/v1/examples/delay/:ms", exampleDelay);
demoRouter.get("/v1/examples/text", exampleText);
demoRouter.get("/v1/examples/html", exampleHtml);
demoRouter.get("/v1/examples/xml", exampleXml);
demoRouter.get("/v1/examples/invalid-json", exampleInvalidJson);
demoRouter.get("/v1/examples/empty", exampleEmpty);
demoRouter.get("/v1/examples/compressed/:kind", compressedExample);
demoRouter.get("/v1/echo", echo);
demoRouter.get("/v1/status/:code", statusCode);
demoRouter.get("/v1/slow", slow);
demoRouter.get("/v1/gzip", gzip);
demoRouter.get("/v1/samples/:kind", formatSamples);
demoRouter.get("/v1/cookies/set", setCookies);
demoRouter.get("/v1/cookies/echo", cookieEcho);
demoRouter.get("/v1/:dataset/orders", listOrders);
demoRouter.post("/v1/:dataset/orders", createOrder);
demoRouter.get("/v1/:dataset/orders/:orderId", getOrder);
demoRouter.patch("/v1/:dataset/orders/:orderId", updateOrder);
demoRouter.delete("/v1/:dataset/orders/:orderId", deleteOrder);
