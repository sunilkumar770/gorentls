import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSession, type SessionContext } from '@/lib/auth/requireSession';
import { verifyCronSecret } from '@/lib/cronAuth';
import type { UserRole } from '@/types';

export type ApiAuthConfig = { allowedRoles?: UserRole[] } | 'cron' | 'public';

export interface ApiHandlerContext<
  TQuery extends z.ZodTypeAny | undefined = undefined,
  TBody extends z.ZodTypeAny | undefined = undefined,
  TParams = Record<string, string | string[] | undefined>,
> {
  req: NextRequest;
  session: SessionContext | null;
  query: TQuery extends z.ZodTypeAny ? z.infer<TQuery> : undefined;
  body: TBody extends z.ZodTypeAny ? z.infer<TBody> : undefined;
  params: TParams;
}

export interface CreateApiHandlerOptions<
  TQuery extends z.ZodTypeAny | undefined = undefined,
  TBody extends z.ZodTypeAny | undefined = undefined,
  TParams = Record<string, string | string[] | undefined>,
> {
  auth: ApiAuthConfig;
  querySchema?: TQuery;
  bodySchema?: TBody;
  handler: (
    ctx: ApiHandlerContext<TQuery, TBody, TParams>
  ) => Promise<NextResponse | Response> | NextResponse | Response;
}

function getSearchParams(req: NextRequest): URLSearchParams {
  if (req.nextUrl?.searchParams) {
    return req.nextUrl.searchParams;
  }
  return new URL(req.url).searchParams;
}

export interface NextRouteContext<TParams = Record<string, string>> {
  params: Promise<TParams>;
}

export interface NextRouteHandler<TParams = Record<string, string>> {
  (req: NextRequest): Promise<NextResponse | Response>;
  (req: NextRequest, context: NextRouteContext<TParams>): Promise<NextResponse | Response>;
}

/**
 * Standard Next.js 16 App Router API handler wrapper.
 * Enforces cron/session auth, Zod query/body validation, and sanitized 500 error responses.
 */
export function createApiHandler<
  TQuery extends z.ZodTypeAny | undefined = undefined,
  TBody extends z.ZodTypeAny | undefined = undefined,
  TParams = Record<string, string>,
>(options: CreateApiHandlerOptions<TQuery, TBody, TParams>): NextRouteHandler<TParams> {
  return (async (
    req: NextRequest,
    context?: { params?: Promise<TParams> | TParams }
  ): Promise<NextResponse | Response> => {
    try {
      let session: SessionContext | null = null;

      if (options.auth === 'cron') {
        if (!verifyCronSecret(req)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized' },
            { status: 401 }
          );
        }
      } else if (options.auth && typeof options.auth === 'object') {
        const authResult = await requireSession(req, options.auth);
        if (authResult.errorResponse) {
          return authResult.errorResponse;
        }
        session = authResult.session;
      }

      let parsedQuery: unknown = undefined;
      if (options.querySchema) {
        const searchParams = getSearchParams(req);
        const rawQuery = Object.fromEntries(searchParams.entries());
        const queryValidation = options.querySchema.safeParse(rawQuery);
        if (!queryValidation.success) {
          const firstIssue = queryValidation.error.issues[0];
          return NextResponse.json(
            {
              success: false,
              error: firstIssue?.message || 'Invalid query parameters',
              issues: queryValidation.error.issues,
            },
            { status: 400 }
          );
        }
        parsedQuery = queryValidation.data;
      }

      let parsedBody: unknown = undefined;
      if (options.bodySchema) {
        let rawBody: unknown;
        try {
          rawBody = await req.json();
        } catch {
          return NextResponse.json(
            { success: false, error: 'Invalid JSON request payload' },
            { status: 400 }
          );
        }

        const bodyValidation = options.bodySchema.safeParse(rawBody);
        if (!bodyValidation.success) {
          const firstIssue = bodyValidation.error.issues[0];
          return NextResponse.json(
            {
              success: false,
              error: firstIssue?.message || 'Validation failed',
              issues: bodyValidation.error.issues,
            },
            { status: 400 }
          );
        }
        parsedBody = bodyValidation.data;
      }

      const params = context?.params
        ? await Promise.resolve(context.params)
        : ({} as TParams);

      return await options.handler({
        req,
        session,
        query: parsedQuery as TQuery extends z.ZodTypeAny ? z.infer<TQuery> : undefined,
        body: parsedBody as TBody extends z.ZodTypeAny ? z.infer<TBody> : undefined,
        params,
      });
    } catch (err) {
      console.error('[createApiHandler] Unhandled route error:', err);
      return NextResponse.json(
        { success: false, error: 'Internal Server Error' },
        { status: 500 }
      );
    }
  }) as NextRouteHandler<TParams>;
}
