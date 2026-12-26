import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

async function withClient(env, run) {
  const client = new Client({ name: "test", version: "0" });
  const errors = [];
  client.onerror = (error) => errors.push(error);
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["--import", new URL("./stub-search-api.mjs", import.meta.url).href, path("../build/index.js")],
      env,
      stderr: "ignore",
    })
  );
  try {
    await run(client);
  } finally {
    await client.close();
  }
  assert.deepEqual(errors, [], "stdout carried something other than MCP messages");
}

const textOf = (result) => result.content[0].text;

const env = { GOOGLE_API_KEY: "FAKEKEY", GOOGLE_CX: "cx" };

test("lists the tools", async () => {
  await withClient({}, async (client) => {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 11);
  });
});

test("image search returns the image and page URLs", async () => {
  await withClient(env, async (client) => {
    const text = textOf(
      await client.callTool({ name: "deep_search", arguments: { query: "q", search_type: "images" } })
    );
    assert.match(text, /https:\/\/img\.example\/a\.png/);
    assert.match(text, /https:\/\/page\.example\//);
  });
});

test("the API key does not end up in an error", async () => {
  await withClient(env, async (client) => {
    const text = textOf(await client.callTool({ name: "deep_search", arguments: { query: "fail" } }));
    assert.match(text, /Bad request/);
    assert.doesNotMatch(text, /FAKEKEY/);
  });
});

test("fetch_page refuses a private address", async () => {
  await withClient(env, async (client) => {
    const result = await client.callTool({
      name: "fetch_page",
      arguments: { url: "http://169.254.169.254/latest/meta-data/" },
    });
    assert.match(textOf(result), /Could not extract content/);
  });
});

test("the report keeps its line breaks", async () => {
  await withClient(env, async (client) => {
    const created = textOf(
      await client.callTool({ name: "research_session", arguments: { action: "create", topic: "Topic one.", depth: "basic" } })
    );
    const sessionId = created.match(/rs_\w+/)[0];
    const report = textOf(
      await client.callTool({ name: "research_session", arguments: { action: "complete", sessionId } })
    );
    assert.match(report, /^# .*Topic one\.\n\n## Executive Summary\n/);
  });
});
