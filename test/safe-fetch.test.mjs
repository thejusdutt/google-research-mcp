import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import zlib from "node:zlib";
import { isBlockedAddress, safeFetch } from "../build/safe-fetch.js";

let server;
let base;
let hits = 0;

before(async () => {
  server = http.createServer((request, response) => {
    hits++;
    response.setHeader("content-type", "text/html");
    if (request.url === "/to-metadata") {
      response.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
      return response.end();
    }
    if (request.url === "/to-file") {
      response.writeHead(302, { location: "file:///etc/passwd" });
      return response.end();
    }
    if (request.url === "/redirect") {
      response.writeHead(302, { location: "/page" });
      return response.end();
    }
    if (request.url === "/loop") {
      response.writeHead(302, { location: "/loop" });
      return response.end();
    }
    if (request.url === "/bomb") {
      response.setHeader("content-encoding", "gzip");
      return response.end(zlib.gzipSync(Buffer.alloc(20 * 1024 * 1024, "a")));
    }
    if (request.url === "/slow") return response.write("start");
    if (request.url === "/pdf") response.setHeader("content-type", "application/pdf");
    response.end("page text");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

// Lets a test reach the local server and keeps every other rule
const isBlocked = (address) => address !== "127.0.0.1" && isBlockedAddress(address);

test("private, local and metadata addresses are blocked", () => {
  for (const address of [
    "0.0.0.0", "10.1.2.3", "100.100.100.200", "127.0.0.1", "169.254.169.254",
    "172.16.0.1", "172.31.255.255", "192.168.1.1", "224.0.0.1", "255.255.255.255",
    "::", "::1", "fe80::1", "fe80::1%eth0", "fd00:ec2::254", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:a9fe:a9fe", "::7f00:1", "64:ff9b::10.0.0.1",
    "2002:7f00:1::", "2001:db8::1", "not an address",
  ]) {
    assert.equal(isBlockedAddress(address), true, address);
  }
});

test("public addresses are allowed", () => {
  for (const address of [
    "1.1.1.1", "172.32.0.1", "192.169.0.1", "::ffff:8.8.8.8", "64:ff9b::8.8.8.8",
    "2606:4700:4700::1111", "2a00:1450:4001:80b::200e",
  ]) {
    assert.equal(isBlockedAddress(address), false, address);
  }
});

test("a local server is never contacted, however the host is written", async () => {
  const port = new URL(base).port;
  const before = hits;
  for (const host of ["127.0.0.1", "localhost", "2130706433", "0x7f.1", "[::1]", "[::ffff:127.0.0.1]"]) {
    await assert.rejects(safeFetch(`http://${host}:${port}/page`), /Blocked/, host);
  }
  assert.equal(hits, before);
});

test("other schemes are blocked", async () => {
  await assert.rejects(safeFetch("file:///etc/passwd"), /Blocked/);
  await assert.rejects(safeFetch("data:text/html,x"), /Blocked/);
});

test("redirects are followed and each target is checked", async () => {
  assert.equal((await safeFetch(`${base}/redirect`, { isBlocked })).body, "page text");
  await assert.rejects(safeFetch(`${base}/to-metadata`, { isBlocked }), /Blocked/);
  await assert.rejects(safeFetch(`${base}/to-file`, { isBlocked }), /Blocked/);
  await assert.rejects(safeFetch(`${base}/loop`, { isBlocked }), /Too many redirects/);
});

test("the body limit applies after decompression", async () => {
  const { body } = await safeFetch(`${base}/bomb`, { isBlocked, maxBytes: 1000 });
  assert.equal(body.length, 1000);
});

test("the deadline covers the body", async () => {
  await assert.rejects(safeFetch(`${base}/slow`, { isBlocked, timeoutMs: 300 }), /timeout/);
});

test("binary content is not downloaded", async () => {
  const { contentType, body } = await safeFetch(`${base}/pdf`, { isBlocked });
  assert.equal(contentType, "application/pdf");
  assert.equal(body, "");
});
