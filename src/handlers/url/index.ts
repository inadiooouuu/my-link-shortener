import type { Context } from "hono";
import * as Effect from "effect/Effect";
import { shortenUrlSchema, getUrlSchema, updateUrlSchema } from "@/schemas/url";
import { createUrlShortenService } from "@/services/url";
import { createUrlKVRepository } from "@/repositories/url";
import {
  InvalidSlug,
  InvalidUrl,
  RepositoryUnavailable,
} from "@/shared/http/errors";
import { ErrorPresenter } from "@/shared/http/presenter";
import { reply } from "@/shared/http/reply";

const repository = (c: Context) =>
  Effect.suspend(() => {
    const kv = c.env?.MY_SHORTENER_APP as KVNamespace | undefined;
    return kv
      ? Effect.succeed(createUrlKVRepository(kv))
      : Effect.fail(new RepositoryUnavailable({ binding: "MY_SHORTENER_APP" }));
  });

const service = (c: Context) =>
  Effect.map(repository(c), (repo) => createUrlShortenService(repo));

const firstIssue = (issues: { message?: string }[]): string =>
  issues[0]?.message ?? "Invalid input";

export class UrlHandler {
  shorten = async (c: Context): Promise<Response> => {
    const body = await c.req.json().catch(() => null);
    const parsed = shortenUrlSchema.safeParse(body);

    if (!parsed.success) {
      return reply(c, Effect.fail(new InvalidUrl({ reason: firstIssue(parsed.error.issues) })), 201);
    }

    const program = Effect.flatMap(service(c), (s) =>
      s.shorten(parsed.data.url, parsed.data.custom_slug)
    );

    return reply(c, program, 201);
  };

  redirect = async (c: Context): Promise<Response> => {
    const parsed = getUrlSchema.safeParse({ slug: c.req.param("slug") });

    if (!parsed.success) {
      return ErrorPresenter.toResponse(c, new InvalidSlug({ reason: firstIssue(parsed.error.issues) }));
    }

    const program = Effect.flatMap(service(c), (s) => s.resolve(parsed.data.slug));

    return Effect.runPromise(
      program.pipe(
        Effect.match({
          onFailure: (error) => ErrorPresenter.toResponse(c, error),
          onSuccess: (target) => c.redirect(target, 302),
        })
      )
    );
  };

  stats = async (c: Context): Promise<Response> => {
    const parsed = getUrlSchema.safeParse({ slug: c.req.param("slug") });

    if (!parsed.success) {
      return reply(c, Effect.fail(new InvalidSlug({ reason: firstIssue(parsed.error.issues) })));
    }

    const program = Effect.map(
      Effect.flatMap(service(c), (s) => s.getStats(parsed.data.slug)),
      (record) => ({
        slug: record.slug,
        original_url: record.original_url,
        clicks: record.clicks,
        created_at: record.created_at.toISOString(),
      })
    );

    return reply(c, program);
  };

  update = async (c: Context): Promise<Response> => {
    const parsedSlug = getUrlSchema.safeParse({ slug: c.req.param("slug") });
    if (!parsedSlug.success) {
      return reply(c, Effect.fail(new InvalidSlug({ reason: firstIssue(parsedSlug.error.issues) })));
    }

    const body = await c.req.json().catch(() => null);
    const parsedBody = updateUrlSchema.safeParse(body);
    if (!parsedBody.success) {
      return reply(c, Effect.fail(new InvalidUrl({ reason: firstIssue(parsedBody.error.issues) })));
    }

    const program = Effect.flatMap(service(c), (s) =>
      s.update(parsedSlug.data.slug, parsedBody.data.url)
    );

    return reply(c, program);
  };

  delete = async (c: Context): Promise<Response> => {
    const parsed = getUrlSchema.safeParse({ slug: c.req.param("slug") });

    if (!parsed.success) {
      return reply(c, Effect.fail(new InvalidSlug({ reason: firstIssue(parsed.error.issues) })));
    }

    const program = Effect.as(
      Effect.flatMap(service(c), (s) => s.remove(parsed.data.slug)),
      { message: "Short URL deleted successfully" }
    );

    return reply(c, program);
  };

  list = async (c: Context): Promise<Response> => {
    const limitQuery = c.req.query("limit");
    const parsedLimit = limitQuery ? Number.parseInt(limitQuery, 10) : undefined;
    const limit = parsedLimit !== undefined && Number.isFinite(parsedLimit) ? parsedLimit : undefined;
    const cursor = c.req.query("cursor") || undefined;

    const program = Effect.flatMap(service(c), (s) => s.list({ limit, cursor }));

    return reply(c, program);
  };
}

export default new UrlHandler();
