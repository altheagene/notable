import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import "./app.css";
import { LoadingBar } from "./components/loadingBar";

export const links: Route.LinksFunction = () => [
  { rel: "icon", type: "image/png", href: "/favicon.png" },
  { rel: "apple-touch-icon", href: "/favicon.png" },
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  {
    rel: "preconnect",
    href: "https://fonts.gstatic.com",
    crossOrigin: "anonymous",
  },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Inter:ital,opsz,wght@0,14..32,100..900;1,14..32,100..900&display=swap",
  },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,200..800&family=Manrope:wght@200..800&display=swap"

  },
  {
    rel: "stylesheet",
    href: "https://cdn.jsdelivr.net/npm/bootstrap-icons@1.13.1/font/bootstrap-icons.css"
  }
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return (
    <>
      <LoadingBar />
      <Outlet />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  const title = notFound ? "We couldn't find that page" : "Something went wrong";
  const details = notFound
    ? "The link may be old, or the page may have moved."
    : "Notable hit a snag loading this page. Your stacks are safe. Try again, or head back to your stacks.";
  const stack = import.meta.env.DEV && error instanceof Error ? error.stack : undefined;

  return (
    <main className="error-page">
      <div className="error-page-card">
        <div className="error-page-cards" aria-hidden="true">
          <span></span><span></span><span>{notFound ? "?" : "!"}</span>
        </div>
        <h1>{title}</h1>
        <p>{details}</p>
        <div className="error-page-actions">
          <a href="/main/mystack" className="error-page-primary">
            <i className="bi bi-collection" aria-hidden="true"></i>
            My stacks
          </a>
          {notFound ? (
            <a href="/" className="error-page-secondary">Home</a>
          ) : (
            <button type="button" className="error-page-secondary" onClick={() => window.location.reload()}>
              <i className="bi bi-arrow-clockwise" aria-hidden="true"></i>
              Try again
            </button>
          )}
        </div>
        {stack && (
          <pre>
            <code>{stack}</code>
          </pre>
        )}
      </div>
    </main>
  );
}
