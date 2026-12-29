import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { DomainError } from "./errors";

export interface ApiErrorBody {
  readonly error: string;
  readonly code: string;
  readonly details?: Record<string, unknown>;
}

const STATUS: Record<DomainError["_tag"], ContentfulStatusCode> = {
  InvalidUrl: 400,
  InvalidSlug: 400,
  SlugTaken: 409,
  LinkNotFound: 404,
  RepositoryUnavailable: 500,
  StorageFailure: 502,
};

const CODE: Record<DomainError["_tag"], string> = {
  InvalidUrl: "invalid_url",
  InvalidSlug: "invalid_slug",
  SlugTaken: "slug_taken",
  LinkNotFound: "not_found",
  RepositoryUnavailable: "misconfigured",
  StorageFailure: "storage_failure",
};

function messageOf(error: DomainError): string {
  switch (error._tag) {
    case "InvalidUrl":
      return error.reason;
    case "InvalidSlug":
      return error.reason;
    case "SlugTaken":
      return `Slug '${error.slug}' is already in use`;
    case "LinkNotFound":
      return `No link for '${error.slug}'`;
    case "RepositoryUnavailable":
      return "Storage is not configured";
    case "StorageFailure":
      return "Storage is unavailable";
  }
}

function detailsOf(error: DomainError): Record<string, unknown> {
  switch (error._tag) {
    case "InvalidUrl":
      return { reason: error.reason };
    case "InvalidSlug":
      return { reason: error.reason };
    case "SlugTaken":
      return { slug: error.slug };
    case "LinkNotFound":
      return { slug: error.slug };
    case "RepositoryUnavailable":
      return { binding: error.binding };
    case "StorageFailure":
      return { op: error.op };
  }
}

export class ErrorPresenter {
  static body(error: DomainError): ApiErrorBody {
    return {
      error: messageOf(error),
      code: CODE[error._tag],
      details: detailsOf(error),
    };
  }

  static status(error: DomainError): ContentfulStatusCode {
    return STATUS[error._tag];
  }

  static toResponse(c: Context, error: DomainError): Response {
    return c.json(ErrorPresenter.body(error), ErrorPresenter.status(error));
  }
}
