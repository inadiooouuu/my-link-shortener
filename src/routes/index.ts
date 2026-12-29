import type { Hono } from "hono";
import type { BlankSchema } from "hono/types";
import type { Bindings } from "@/types";

import urlRoutes from "./url";

export const init = (app: Hono<{ Bindings: Bindings }, BlankSchema, "/">) => {
  app.get("/", (c) =>
    c.json({
      service: "my-link-shortener",
      status: "ok",
      endpoints: [
        "POST /api/shorten",
        "GET /api/stats/:slug",
        "GET /api/links",
        "PUT /api/url/:slug",
        "DELETE /api/url/:slug",
        "GET /:slug",
      ],
    })
  );

  app.post(urlRoutes.shorten.path, urlRoutes.shorten.handler);
  app.get(urlRoutes.stats.path, urlRoutes.stats.handler);
  app.put(urlRoutes.update.path, urlRoutes.update.handler);
  app.delete(urlRoutes.delete.path, urlRoutes.delete.handler);
  app.get(urlRoutes.list.path, urlRoutes.list.handler);

  app.get(urlRoutes.redirect.path, urlRoutes.redirect.handler);
};
