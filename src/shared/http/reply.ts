import * as Effect from "effect/Effect";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { DomainError } from "./errors";
import { ErrorPresenter } from "./presenter";

export const reply = <A>(
  c: Context,
  program: Effect.Effect<A, DomainError>,
  status: ContentfulStatusCode = 200
): Promise<Response> =>
  Effect.runPromise(
    program.pipe(
      Effect.match({
        onFailure: (error) => ErrorPresenter.toResponse(c, error),
        onSuccess: (body) => c.json(body, status),
      })
    )
  );
