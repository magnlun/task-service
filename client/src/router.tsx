import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { loadAccount, loadApp, loadGroup } from "./loaders";
import GroupPage from "./pages/GroupPage";
import Muted from "./ui/Muted";
import NoGroupSelected from "./pages/NoGroupSelected";
import { setOnNewData } from "./queries";
import Root from "./pages/Root";
import SettingsPage from "./pages/SettingsPage";

const rootRoute = createRootRoute({ component: Root });

/*
 * The pages of a logged-in user. The loaders answer from the query cache when they can and fetch in the background
 * (see queries.ts), so the router keeps no cache of its own: it runs the loader every time a page is opened.
 */
const fresh = { staleTime: Infinity, gcTime: 0 };

// Has no component of its own: Root shows the layout (SignedIn), which reads this data
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  loader: loadApp,
  ...fresh,
  // Shown from the start: Root must be there to connect while this loads
  pendingComponent: () => <Muted>Laddar…</Muted>,
  pendingMs: 0,
  pendingMinMs: 0, // and gone as soon as there is something to show (the default keeps it for 500 ms)
});

const indexRoute = createRoute({ getParentRoute: () => appRoute, path: "/", component: NoGroupSelected });
const notFoundRoute = createRoute({ getParentRoute: () => appRoute, path: "$", component: () => <Muted>Sidan finns inte.</Muted> });

// The login and register pages have no components of their own: Root shows them when nobody is logged in
const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login" });
const registerRoute = createRoute({ getParentRoute: () => rootRoute, path: "/register" });
const settingsRoute = createRoute({ getParentRoute: () => appRoute, path: "/settings", component: SettingsPage, loader: loadAccount, ...fresh });

const groupRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/groups/$groupId",
  component: GroupPage,
  // ?month=2026-12: which month of tasks is shown (this month if missing or malformed)
  // (Month or flow view is the user's setting, not part of the address.)
  validateSearch: (search: Record<string, unknown>): { month?: string } => ({
    ...(typeof search.month === "string" && /^\d{4}-\d{2}$/.test(search.month) ? { month: search.month } : {}),
  }),
  loaderDeps: ({ search }) => ({ month: search.month }),
  loader: ({ params, deps, parentMatchPromise }) =>
      loadGroup(params.groupId, deps.month, parentMatchPromise.then((app) => app.loaderData)),
  ...fresh,
});

// Has no component of its own: GroupPage reads the taskId and shows the details panel
const taskRoute = createRoute({ getParentRoute: () => groupRoute, path: "tasks/$taskId" });

const forgotRoute = createRoute({ getParentRoute: () => rootRoute, path: "/forgot-password" });
const resetRoute = createRoute({ getParentRoute: () => rootRoute, path: "/reset-password/$uid/$token" });
// The link in the mail that confirms an email address. Root shows it, logged in or not.
const confirmRoute = createRoute({ getParentRoute: () => rootRoute, path: "/confirm-email/$uid/$token" });

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    appRoute.addChildren([indexRoute, settingsRoute, groupRoute.addChildren([taskRoute]), notFoundRoute]),
    loginRoute, registerRoute, forgotRoute, resetRoute, confirmRoute,
  ]),
});

// A background fetch brought something new: run the loaders again, which now read it from the cache
setOnNewData(() => void router.invalidate());

// Makes links, params and navigation type-checked against the routes above
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}