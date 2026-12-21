// Production web server. Same as react-router-serve, plus one setting it lacks:
// behind a hosting proxy (Render, Railway) it trusts the proxy's X-Forwarded-*
// headers, so the app sees the real https address. Without that, React Router's
// cross-site check compares the browser's https Origin with an http request URL
// and refuses every form post (login, sign up, Try the demo).
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import express from "express";
import compression from "compression";
import morgan from "morgan";
import { createRequestHandler } from "@react-router/express";

const root = path.dirname(fileURLToPath(import.meta.url));
const build = await import(pathToFileURL(path.join(root, "build/server/index.js")).href);
const clientDir = path.join(root, "build/client");

const app = express();
app.disable("x-powered-by");
// How many proxies sit in front of the app. Same setting the backend uses.
const hops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? "0", 10);
if (hops > 0) app.set("trust proxy", hops);

app.use(compression());
app.use("/assets", express.static(path.join(clientDir, "assets"), { immutable: true, maxAge: "1y" }));
app.use(express.static(clientDir));
app.use(express.static(path.join(root, "public"), { maxAge: "1h" }));
app.use(morgan("tiny"));
app.all("/{*splat}", createRequestHandler({ build, mode: process.env.NODE_ENV }));

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const server = app.listen(port, process.env.HOST ?? "0.0.0.0", () => {
  console.log(`[notable] web server on port ${port}${hops > 0 ? `, trusting ${hops} proxy hop(s)` : ""}`);
});
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => server.close());
