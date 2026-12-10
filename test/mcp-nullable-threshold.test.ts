import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { generateToolsFromSpec, buildRequestBody } from "../src/openapi-to-mcp.js";

/**
 * #625 (#622 D6): OpenAPI `nullable: true` body properties become a JSON Schema
 * type list `[T, "null"]` so a client may send null (clear). No other keyword
 * (minimum/maximum) is passed through; non-nullable properties are unchanged.
 */

function specWith(props: Record<string, unknown>) {
  return {
    openapi: "3.0.0",
    paths: {
      "/v1/black-list/incidents": {
        post: {
          operationId: "IncidentsController_create",
          parameters: [],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/Body" } } },
          },
          responses: {},
        },
      },
    },
    components: { schemas: { Body: { type: "object", properties: props } } },
  } as unknown as Parameters<typeof generateToolsFromSpec>[0];
}

describe("#625 nullable body properties", () => {
  it("N-1: nullable:true -> [T,'null']; plain props stay a string; no min/max/nullable passthrough", () => {
    const { tools } = generateToolsFromSpec(
      specWith({
        name: { type: "string" },
        traceSniffingThresholdUsd: { type: "number", nullable: true, minimum: 1, maximum: 1000000, description: "d" },
        flag: { type: "boolean", nullable: false },
      })
    );
    const props = tools.find((t) => t.name === "create_incident")!.inputSchema.properties as Record<string, Record<string, unknown>>;
    assert.deepStrictEqual(props.traceSniffingThresholdUsd!.type, ["number", "null"]);
    assert.strictEqual(props.name!.type, "string");
    assert.strictEqual(props.flag!.type, "boolean");
    assert.deepStrictEqual(
      Object.keys(props.traceSniffingThresholdUsd!).sort(),
      ["description", "type"]
    );
  });

  it("N-2: the shipped spec widens only traceSniffingThresholdUsd on create_incident and update_incident", () => {
    const spec = JSON.parse(readFileSync("docs/blacklist-api-endpoints.json", "utf8"));
    const { tools } = generateToolsFromSpec(spec);
    const widened: string[] = [];
    for (const t of tools) {
      for (const [k, v] of Object.entries(t.inputSchema.properties)) {
        if (Array.isArray(v.type)) widened.push(`${t.name}.${k}`);
      }
    }
    assert.deepStrictEqual(widened.sort(), [
      "create_incident.traceSniffingThresholdUsd",
      "update_incident.traceSniffingThresholdUsd",
    ]);
  });

  it("N-3: an explicit null is forwarded in the body (clear); undefined is dropped", () => {
    const body = buildRequestBody({ traceSniffingThresholdUsd: null, name: undefined }, ["traceSniffingThresholdUsd", "name"]);
    assert.deepStrictEqual(body, { traceSniffingThresholdUsd: null });
  });
});
