import urlHandler from "@/handlers/url";

export const urlRoutes = {
  shorten: {
    path: "/api/shorten",
    method: "POST" as const,
    handler: urlHandler.shorten,
    description: "Shorten a URL",
  },

  redirect: {
    path: "/:slug",
    method: "GET" as const,
    handler: urlHandler.redirect,
    description: "Redirect to original URL",
  },

  stats: {
    path: "/api/stats/:slug",
    method: "GET" as const,
    handler: urlHandler.stats,
    description: "Get URL statistics",
  },

  update: {
    path: "/api/url/:slug",
    method: "PUT" as const,
    handler: urlHandler.update,
    description: "Update a shortened URL destination",
  },

  delete: {
    path: "/api/url/:slug",
    method: "DELETE" as const,
    handler: urlHandler.delete,
    description: "Delete a shortened URL",
  },

  list: {
    path: "/api/links",
    method: "GET" as const,
    handler: urlHandler.list,
    description: "List all shortened URLs",
  },
};

export default urlRoutes;
