import * as Effect from "effect/Effect";
import { nanoid } from "nanoid";
import { BaseHostname } from "@/shared/constants";
import UrlKVRepository from "@/repositories/url/url-kv.repository";
import { LinkNotFound, SlugTaken, StorageFailure } from "@/shared/http/errors";
import { ShortenUrlResponse, UrlRecord } from "@/models/url/type";

export class UrlShortenService {
  constructor(
    private repository: UrlKVRepository,
    private hostname: string = BaseHostname
  ) {}

  private generateSlug(): string {
    return nanoid(8);
  }

  private buildShortUrl(slug: string): string {
    return `https://${this.hostname}/${slug}`;
  }

  shorten(
    original_url: string,
    custom_slug?: string
  ): Effect.Effect<ShortenUrlResponse, SlugTaken | StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      if (custom_slug) {
        const exists = yield* self.repository.slugExists(custom_slug);
        if (exists) return yield* Effect.fail(new SlugTaken({ slug: custom_slug }));
      }

      const slug = custom_slug ?? self.generateSlug();
      const record: UrlRecord = {
        id: nanoid(),
        slug,
        original_url,
        created_at: new Date(),
        clicks: 0,
      };

      yield* self.repository.create(record);

      return {
        short_url: self.buildShortUrl(slug),
        slug,
        original_url,
        created_at: record.created_at.toISOString(),
      };
    });
  }

  resolve(slug: string): Effect.Effect<string, LinkNotFound | StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const record = yield* self.repository.findBySlug(slug);
      if (!record) return yield* Effect.fail(new LinkNotFound({ slug }));
      // A failed click count must never block the redirect.
      yield* self.repository
        .incrementClicks(slug)
        .pipe(Effect.catchAll(() => Effect.void));
      return record.original_url;
    });
  }

  getStats(slug: string): Effect.Effect<UrlRecord, LinkNotFound | StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const record = yield* self.repository.findBySlug(slug);
      if (!record) return yield* Effect.fail(new LinkNotFound({ slug }));
      return record;
    });
  }

  update(
    slug: string,
    original_url: string
  ): Effect.Effect<ShortenUrlResponse, LinkNotFound | StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const updated = yield* self.repository.update(slug, { original_url });
      if (!updated) return yield* Effect.fail(new LinkNotFound({ slug }));
      return {
        short_url: self.buildShortUrl(slug),
        slug,
        original_url,
        created_at: updated.created_at.toISOString(),
      };
    });
  }

  remove(slug: string): Effect.Effect<void, LinkNotFound | StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const deleted = yield* self.repository.remove(slug);
      if (!deleted) return yield* Effect.fail(new LinkNotFound({ slug }));
    });
  }

  list(options?: {
    limit?: number;
    cursor?: string;
  }): Effect.Effect<{ records: (UrlRecord & { short_url: string })[]; cursor?: string }, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const result = yield* self.repository.list(options);
      return {
        records: result.records.map((record) => ({
          ...record,
          short_url: self.buildShortUrl(record.slug),
        })),
        cursor: result.cursor,
      };
    });
  }
}

export function createUrlShortenService(
  repository: UrlKVRepository,
  hostname?: string
): UrlShortenService {
  return new UrlShortenService(repository, hostname);
}
