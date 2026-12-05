import { PassThrough } from "stream";
import { IncomingMessage, ServerResponse } from "http";
import { Socket } from "net";
import type { Express } from "express";

export interface TestResponse {
  statusCode: number;
  body: any;
  text: string;
  headers: Record<string, string | string[]>;
}

/**
 * Dispatches an HTTP request directly through the Express application pipeline
 * without binding a TCP port.
 */
export function dispatchRequest(
  app: Express,
  options: {
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    path: string;
    headers?: Record<string, string>;
    body?: unknown;
  }
): Promise<TestResponse> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    const req = new IncomingMessage(socket);
    const rawBody =
      options.body !== undefined ? JSON.stringify(options.body) : undefined;

    req.method = options.method;
    req.url = options.path;
    (req as any).originalUrl = options.path;

    const normalizedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(options.headers ?? {})) {
      normalizedHeaders[k.toLowerCase()] = v;
    }
    if (rawBody !== undefined) {
      normalizedHeaders["content-type"] =
        normalizedHeaders["content-type"] ?? "application/json";
      normalizedHeaders["content-length"] = Buffer.byteLength(rawBody).toString();
    }
    req.headers = normalizedHeaders;

    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    let resolved = false;

    const origWrite = res.write.bind(res);
    res.write = ((chunk: any, ...args: any[]) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      return origWrite(chunk, ...args);
    }) as any;

    const origEnd = res.end.bind(res);
    res.end = ((chunk?: any, ...args: any[]) => {
      if (chunk && typeof chunk !== "function") {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      if (!resolved) {
        resolved = true;
        // Strip HTTP header prefix if ServerResponse wrote raw headers to socket;
        // capture only chunks passed to write/end directly.
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed: any = text;
        try {
          parsed = text ? JSON.parse(text) : {};
        } catch {
          // Non-JSON body
        }
        const headers: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(res.getHeaders())) {
          if (v !== undefined) {
            headers[k.toLowerCase()] = v as string | string[];
          }
        }
        resolve({
          statusCode: res.statusCode,
          body: parsed,
          text,
          headers,
        });
      }
      return origEnd(chunk, ...args);
    }) as any;

    // Attach a writable stream as dummy socket so ServerResponse.end() cork/uncork works cleanly
    const dummySocket = new PassThrough();
    (res as any).assignSocket?.(dummySocket);

    (app as any)(req, res, (err: any) => {
      if (err) {
        reject(err);
      } else if (!resolved) {
        resolved = true;
        resolve({
          statusCode: 404,
          body: {},
          text: "",
          headers: {},
        });
      }
    });

    if (rawBody !== undefined) {
      req.push(Buffer.from(rawBody));
    }
    req.push(null);
  });
}
