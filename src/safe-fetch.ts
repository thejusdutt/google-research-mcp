/**
 * Fetches a page whose URL is not trusted (search results, tool input).
 *
 * - http and https only
 * - refuses private, loopback, link-local, cloud metadata and other non-public
 *   addresses, for the first URL and for every redirect
 * - checks the address the socket connects to, so DNS rebinding does not help
 * - one deadline for the whole request, and a cap on the decompressed body
 */
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

export class BlockedUrlError extends Error {}

export interface SafeFetchOptions {
  timeoutMs?: number;
  /** Bytes kept after decompression. The rest is dropped. */
  maxBytes?: number;
  headers?: Record<string, string>;
  /** Replaced in tests only, to reach a local server. */
  isBlocked?: (address: string) => boolean;
}

export interface SafeFetchResult {
  status: number;
  contentType: string;
  body: string;
}

const MAX_REDIRECTS = 10;
const BINARY = /image|video|audio|font|pdf|octet-stream|zip|tar/i;

const blockedV4 = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier NAT, also 100.100.100.200 (Alibaba metadata)
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, also 169.254.169.254 (cloud metadata)
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(address, prefix, "ipv4");
}

/** The eight 16-bit groups of an IPv6 address. */
function groupsOfV6(address: string): number[] {
  // The URL parser gives the short hex form, with no dotted IPv4 tail.
  const short = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const [head, tail] = short.split("::");
  const parse = (part: string | undefined) =>
    part ? part.split(":").map((group) => parseInt(group, 16)) : [];
  const left = parse(head);
  const right = parse(tail);
  return [...left, ...new Array(8 - left.length - right.length).fill(0), ...right];
}

/** True for every address that is not on the public internet. */
export function isBlockedAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return blockedV4.check(address, "ipv4");
  if (family !== 6 || address.includes("%")) return true;

  const g = groupsOfV6(address);
  const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  const leadingZeros = g.findIndex((group) => group !== 0);

  // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::a.b.c.d) reach an IPv4 host.
  if (leadingZeros === 5 && g[5] === 0xffff) return isBlockedAddress(v4(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((group) => group === 0)) {
    return isBlockedAddress(v4(g[6], g[7]));
  }

  if (g[0] < 0x2000 || g[0] > 0x3fff) return true; // only 2000::/3 is global unicast
  if (g[0] === 0x2002) return true; // 6to4, can carry a private IPv4 address
  if (g[0] === 0x2001 && (g[1] < 0x200 || g[1] === 0xdb8)) return true; // Teredo, docs
  if (g[0] === 0x3fff && g[1] < 0x1000) return true; // docs
  return false;
}

function requestOnce(
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
  isBlocked: (address: string) => boolean
): Promise<http.IncomingMessage> {
  const refuse = () => new BlockedUrlError("Blocked: address is not public");

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BlockedUrlError("Blocked: only http and https URLs are allowed");
  }
  // The lookup below is not called when the host is already an IP address.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && isBlocked(host)) throw refuse();

  const lookup: net.LookupFunction = (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, []);
      if (addresses.length === 0 || addresses.some((entry) => isBlocked(entry.address))) {
        return callback(refuse(), []);
      }
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };

  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    transport
      .get(url, { headers, signal, lookup, agent: false }, resolve)
      .on("error", reject);
  });
}

async function readBody(response: http.IncomingMessage, maxBytes: number): Promise<string> {
  const encoding = (response.headers["content-encoding"] || "").trim().toLowerCase();
  const decoder =
    encoding === "gzip" || encoding === "x-gzip"
      ? zlib.createGunzip()
      : encoding === "br"
        ? zlib.createBrotliDecompress()
        : null;
  if (decoder) response.on("error", (error) => decoder.destroy(error));
  const stream = decoder ? response.pipe(decoder) : response;

  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= maxBytes) break;
    }
  } finally {
    response.destroy();
  }
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, maxBytes));
}

export async function safeFetch(
  input: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult> {
  const { timeoutMs = 15000, maxBytes = 5 * 1024 * 1024, isBlocked = isBlockedAddress } = options;
  const signal = AbortSignal.timeout(timeoutMs);
  const headers = { ...options.headers, "Accept-Encoding": "gzip, br" };

  try {
    let url = new URL(input);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await requestOnce(url, headers, signal, isBlocked);
      const status = response.statusCode ?? 0;

      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.destroy();
        url = new URL(response.headers.location, url);
        continue;
      }

      const contentType = response.headers["content-type"] || "";
      if (status < 200 || status >= 300 || BINARY.test(contentType)) {
        response.destroy();
        return { status, contentType, body: "" };
      }
      return { status, contentType, body: await readBody(response, maxBytes) };
    }
    throw new Error("Too many redirects");
  } catch (error) {
    if (signal.aborted) throw new Error(`Request timeout after ${timeoutMs} ms`);
    throw error;
  }
}

/** True for a content type with no text to extract, such as an image or a PDF. */
export function isBinaryType(contentType: string): boolean {
  return BINARY.test(contentType);
}
