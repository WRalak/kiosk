import { errorResponse } from '@kiosk/validation';
import {
  extendZodWithOpenApi,
  OpenApiGeneratorV31,
  OpenAPIRegistry,
  type RouteConfig,
} from '@asteasolutions/zod-to-openapi';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { validationError } from './errors';

extendZodWithOpenApi(z);

type Schema = z.ZodType | undefined;
export type ChangeKind = 'view' | 'own' | 'create' | 'edit' | 'delete';
/** What a request does, kept off the request object. Set by the route itself, before anyone is let in. */
const kinds = new WeakMap<Request, ChangeKind>();
export const kindOf = (req: Request): ChangeKind => kinds.get(req) ?? 'edit';
const OWN = /^\/v1\/admin\/(me|auth|live-ticket|dashboard|reveal|requests)(\/|$)/;
const DELETES = /\/(delete|retire|discard|revoke|remove)$/;
/** Looking, someone's own account, or a change to KIOSK's records: made, taken away or edited. */
export const changeKind = (s: { method: string; path: string; status?: number }): ChangeKind =>
  s.method === 'get'
    ? 'view'
    : OWN.test(s.path)
      ? 'own'
      : s.method === 'delete' || DELETES.test(s.path)
        ? 'delete'
        : s.status === 201
          ? 'create'
          : 'edit';

type Out<S extends Schema> = S extends z.ZodType ? z.output<S> : undefined;
export type Security = 'public' | 'session' | 'admin';

interface RouteSpec<P extends Schema, Q extends Schema, B extends Schema, R extends z.ZodType> {
  method: 'get' | 'post' | 'patch' | 'put' | 'delete';
  /** Express-style path, for example /v1/orders/:id */
  path: string;
  summary: string;
  tag: string;
  security: Security;
  /** Authorisation, run before the request is read or validated. */
  use?: RequestHandler[];
  params?: P;
  query?: Q;
  body?: B;
  response: R;
  status?: number;
  /** For staff: what kind of change it is, where the method, address and status don't say. */
  kind?: ChangeKind;
  handler: (
    input: { params: Out<P>; query: Out<Q>; body: Out<B> },
    req: Request,
    res: Response,
  ) => Promise<z.input<R>>;
}

/**
 * Express routes and the OpenAPI document from one definition. Requests are validated on the way in;
 * responses are parsed on the way out, so a field missing from the schema can never leak.
 */
export class Api {
  readonly router = Router();
  private readonly registry = new OpenAPIRegistry();

  constructor() {
    this.registry.registerComponent('securitySchemes', 'session', { type: 'http', scheme: 'bearer' });
    this.registry.registerComponent('securitySchemes', 'service', {
      type: 'apiKey',
      in: 'header',
      name: 'X-Service-Token',
    });
  }

  route<
    P extends Schema = undefined,
    Q extends Schema = undefined,
    B extends Schema = undefined,
    R extends z.ZodType = z.ZodType,
  >(spec: RouteSpec<P, Q, B, R>): void {
    this.document(spec);
    const kind = spec.kind ?? changeKind(spec);
    const mark: RequestHandler = (req, _res, next) => {
      kinds.set(req, kind);
      next();
    };
    this.router[spec.method](spec.path, mark, ...(spec.use ?? []), async (req, res) => {
      const params = parse<P>(spec.params, req.params);
      const query = parse<Q>(spec.query, req.query);
      const body = parse<B>(spec.body, req.body ?? {});
      const result = await spec.handler({ params, query, body }, req, res);
      const status = spec.status ?? 200;
      res.status(res.statusCode === 200 ? status : res.statusCode).json(spec.response.parse(result));
    });
  }

  private document(spec: RouteSpec<Schema, Schema, Schema, z.ZodType> | object): void {
    const s = spec as RouteSpec<Schema, Schema, Schema, z.ZodType>;
    const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
    const request: NonNullable<RouteConfig['request']> = {};
    if (s.params) request.params = s.params as z.ZodObject;
    if (s.query) request.query = s.query as z.ZodObject;
    if (s.body) request.body = json(s.body);
    this.registry.registerPath({
      method: s.method,
      path: s.path.replace(/:(\w+)/g, '{$1}'),
      summary: s.summary,
      tags: [s.tag],
      security:
        s.security === 'public'
          ? []
          : [s.security === 'admin' ? { session: [], service: [] } : { session: [] }],
      request,
      responses: {
        [s.status ?? 200]: { description: 'OK', ...json(s.response) },
        default: { description: 'Error', ...json(errorResponse) },
      },
    });
  }

  openapi() {
    return new OpenApiGeneratorV31(this.registry.definitions).generateDocument({
      openapi: '3.1.0',
      info: { title: 'KIOSK API', version: '1.0.0' },
    });
  }
}

function parse<S extends Schema>(schema: S | undefined, value: unknown): Out<S> {
  if (!schema) return undefined as Out<S>;
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(result.error);
  return result.data as Out<S>;
}
