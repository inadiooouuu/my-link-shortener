import * as Data from "effect/Data";

export type StorageOp = "get" | "put" | "delete" | "list";

export class InvalidUrl extends Data.TaggedError("InvalidUrl")<{
  readonly reason: string;
}> {}

export class InvalidSlug extends Data.TaggedError("InvalidSlug")<{
  readonly reason: string;
}> {}

export class SlugTaken extends Data.TaggedError("SlugTaken")<{
  readonly slug: string;
}> {}

export class LinkNotFound extends Data.TaggedError("LinkNotFound")<{
  readonly slug: string;
}> {}

export class RepositoryUnavailable extends Data.TaggedError("RepositoryUnavailable")<{
  readonly binding: string;
}> {}

export class StorageFailure extends Data.TaggedError("StorageFailure")<{
  readonly op: StorageOp;
  readonly cause: unknown;
}> {}

export type DomainError =
  | InvalidUrl
  | InvalidSlug
  | SlugTaken
  | LinkNotFound
  | RepositoryUnavailable
  | StorageFailure;
