import * as Effect from "effect/Effect";
import { Url } from "@/models/url";
import { UrlRecord, UrlRecordDTO } from "@/models/url/type";
import { StorageFailure, StorageOp } from "@/shared/http/errors";

export default class UrlKVRepository {
  constructor(private kv: KVNamespace) {}

  private call<A>(op: StorageOp, run: () => Promise<A>): Effect.Effect<A, StorageFailure> {
    return Effect.tryPromise({
      try: run,
      catch: (cause) => new StorageFailure({ op, cause }),
    });
  }

  findBySlug(slug: string): Effect.Effect<UrlRecord | null, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const stored = yield* self.call("get", () =>
        self.kv.get<UrlRecordDTO>(`url:${slug}`, "json")
      );
      return stored ? Url.fromDTO(stored).toRecord() : null;
    });
  }

  findByOriginalUrl(originalUrl: string): Effect.Effect<UrlRecord | null, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const slug = yield* self.call("get", () =>
        self.kv.get(`reverse:${self.hashUrl(originalUrl)}`)
      );
      if (!slug) return null;
      return yield* self.findBySlug(slug);
    });
  }

  slugExists(slug: string): Effect.Effect<boolean, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const record = yield* self.call("get", () => self.kv.get(`url:${slug}`));
      return record !== null;
    });
  }

  create(record: UrlRecord): Effect.Effect<UrlRecord, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const url = new Url({
        id: record.id,
        slug: record.slug,
        original_url: record.original_url,
        created_at: record.created_at.toISOString(),
        expires_at: record.expires_at?.toISOString(),
        clicks: record.clicks,
      });
      const stored = url.toJson();
      const expirationTtl = record.expires_at
        ? Math.floor((record.expires_at.getTime() - Date.now()) / 1000)
        : undefined;
      const ttl = expirationTtl && expirationTtl > 0 ? expirationTtl : undefined;

      yield* self.call("put", () =>
        self.kv.put(`url:${record.slug}`, JSON.stringify(stored), { expirationTtl: ttl })
      );
      yield* self.call("put", () =>
        self.kv.put(`reverse:${self.hashUrl(record.original_url)}`, record.slug, {
          expirationTtl: ttl,
        })
      );
      return record;
    });
  }

  update(
    slug: string,
    updates: Partial<UrlRecord>
  ): Effect.Effect<UrlRecord | null, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const existing = yield* self.findBySlug(slug);
      if (!existing) return null;

      const updated: UrlRecord = { ...existing, ...updates };
      const url = new Url({
        id: updated.id,
        slug: updated.slug,
        original_url: updated.original_url,
        created_at: updated.created_at.toISOString(),
        expires_at: updated.expires_at?.toISOString(),
        clicks: updated.clicks,
      });

      yield* self.call("put", () => self.kv.put(`url:${slug}`, JSON.stringify(url.toJson())));

      if (updates.original_url && updates.original_url !== existing.original_url) {
        yield* self.call("delete", () =>
          self.kv.delete(`reverse:${self.hashUrl(existing.original_url)}`)
        );
        yield* self.call("put", () =>
          self.kv.put(`reverse:${self.hashUrl(updates.original_url!)}`, slug)
        );
      }

      return updated;
    });
  }

  incrementClicks(slug: string): Effect.Effect<void, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const record = yield* self.findBySlug(slug);
      if (!record) return;
      const url = new Url({
        id: record.id,
        slug: record.slug,
        original_url: record.original_url,
        created_at: record.created_at.toISOString(),
        expires_at: record.expires_at?.toISOString(),
        clicks: record.clicks + 1,
      });
      yield* self.call("put", () => self.kv.put(`url:${slug}`, JSON.stringify(url.toJson())));
    });
  }

  remove(slug: string): Effect.Effect<boolean, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const record = yield* self.findBySlug(slug);
      if (!record) return false;
      yield* self.call("delete", () => self.kv.delete(`url:${slug}`));
      yield* self.call("delete", () =>
        self.kv.delete(`reverse:${self.hashUrl(record.original_url)}`)
      );
      return true;
    });
  }

  list(options?: {
    limit?: number;
    cursor?: string;
  }): Effect.Effect<{ records: UrlRecord[]; cursor?: string }, StorageFailure> {
    const self = this;
    return Effect.gen(function* () {
      const listResult = yield* self.call("list", () =>
        self.kv.list({
          prefix: "url:",
          limit: options?.limit ?? 100,
          cursor: options?.cursor,
        })
      );
      const records: UrlRecord[] = [];
      for (const key of listResult.keys) {
        const stored = yield* self.call("get", () =>
          self.kv.get<UrlRecordDTO>(key.name, "json")
        );
        if (stored) records.push(Url.fromDTO(stored).toRecord());
      }
      return {
        records,
        cursor: listResult.list_complete ? undefined : listResult.cursor,
      };
    });
  }

  private hashUrl(url: string): string {
    let hash = 0;
    for (let i = 0; i < url.length; i++) {
      const char = url.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }
}

export function createUrlKVRepository(kv: KVNamespace): UrlKVRepository {
  return new UrlKVRepository(kv);
}
