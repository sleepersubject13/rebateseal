import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const headers = Object.fromEntries(
  readFileSync("dist/_headers", "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(": ")),
);
const types = {
  json: "application/json",
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  woff2: "font/woff2",
};
export const server = createServer((req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  if (path === "/live" || path === "/demo")
    return res.writeHead(308, { Location: path + "/" }).end();
  const file = path.endsWith("/") ? path + "index.html" : path;
  if (!/^\/((?:demo|live)\/)?[\w.-]+$/.test(file))
    return res.writeHead(404).end();
  try {
    const bytes = readFileSync("dist" + file);
    res
      .writeHead(200, {
        ...headers,
        "Content-Type": types[file.split(".").pop()] || "text/plain",
      })
      .end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});

if (import.meta.main)
  server.listen(8080, "127.0.0.1", () => console.log("http://127.0.0.1:8080/"));
