import type { Context, Next } from "hono";

export class CommonMiddleware {
  static async error(c: Context, next: Next) {
    try {
      await next();
    } catch (error) {
      console.error("Unhandled error:", error);
      return c.json(
        { error: "Internal server error", code: "internal_error" },
        500
      );
    }
  }

  static async request(c: Context, next: Next) {
    const start = Date.now();
    await next();
    const duration = Date.now() - start;
    console.log(`${c.req.method} ${c.req.path} - ${c.res.status} (${duration}ms)`);
  }
}
