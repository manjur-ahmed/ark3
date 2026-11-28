// Declarative adapter mapping DSL. Deliberately small: JSON Pointer reads,
// an allowlist of strict transforms, and request parameters that are always
// encoded as values (never interpolated into anything executable). No eval,
// no generated code, no regex supplied by the mapping, no target URLs.

import { FieldType, OperationDefinition } from '../operations/registry';

const MAX_LIST_ITEMS = 100;

export const TRANSFORMS = [
  'string', // must already be a string
  'string_from_number', // number -> decimal string (IDs some providers send as numbers)
  'int_strict', // must already be a nonnegative integer
  'int_from_string', // "42" -> 42; rejects "4.2", "-1", "1e3", "42k"
  'boolean', // must already be a boolean
  'iso_datetime', // ISO 8601 string with timezone -> UTC ISO
  'unix_seconds', // integer seconds -> UTC ISO
  'unix_millis', // integer milliseconds -> UTC ISO
  'url_https', // https URL string
  'number_strict', // must already be a finite number (prices, ratings)
  'number_from_string', // "12.50" -> 12.5; rejects "12,50", "1e3", "12€"
  'list', // array -> list output; elements mapped by `each`
] as const;
export type Transform = (typeof TRANSFORMS)[number];

export interface RequestParam {
  /** Canonical input field name. */
  from: string;
  in: 'query' | 'path' | 'body' | 'header';
  name: string;
}

export interface FieldMapping {
  /** JSON Pointer into the upstream response, e.g. /result/likes */
  from: string;
  /** Canonical output path, e.g. like_count */
  to: string;
  transform: Transform;
  /** For transform 'list': element mappings, with pointers relative to each element. */
  each?: FieldMapping[];
}

export interface AdapterMapping {
  request: { params: RequestParam[] };
  response: { fields: FieldMapping[] };
}

export interface EndpointShape {
  method: 'GET' | 'POST';
  baseUrl: string;
  path: string;
  staticHeaders: Record<string, string>;
}

export interface UpstreamRequest {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: string;
}

const POINTER = /^(\/([^~/]|~[01]){1,128}){1,12}$/;
const PARAM_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
// Headers a mapping may never set: credentials are injected by the connector
// after mapping, and routing headers are ours.
const RESERVED_HEADERS = new Set([
  'authorization',
  'cookie',
  'host',
  'proxy-authorization',
  'x-rapidapi-key',
  'x-api-key',
  'x-mock-key',
  'content-length',
  'transfer-encoding',
  'connection',
]);

export class MappingError extends Error {}

/** Static validation against the operation contract. Returns a list of problems (empty = valid). */
export function validateMapping(mapping: unknown, op: OperationDefinition): string[] {
  const problems: string[] = [];
  const m = mapping as AdapterMapping;
  if (!m || typeof m !== 'object' || !m.request || !m.response) return ['Mapping must have request and response sections'];
  if (!Array.isArray(m.request.params)) problems.push('request.params must be an array');
  if (!Array.isArray(m.response.fields)) problems.push('response.fields must be an array');
  if (problems.length) return problems;

  const inputNames = new Set(op.input.map((f) => f.name));
  const mappedInputs = new Set<string>();
  for (const p of m.request.params) {
    if (!inputNames.has(p.from)) problems.push(`request param maps unknown input field "${p.from}"`);
    if (!['query', 'path', 'body', 'header'].includes(p.in)) problems.push(`request param "${p.name}" has invalid location`);
    if (typeof p.name !== 'string' || !PARAM_NAME.test(p.name)) problems.push(`request param name "${p.name}" is not allowed`);
    if (p.in === 'header' && RESERVED_HEADERS.has(String(p.name).toLowerCase())) problems.push(`header "${p.name}" is reserved`);
    mappedInputs.add(p.from);
  }
  for (const field of op.input) {
    if (field.required !== false && !mappedInputs.has(field.name)) problems.push(`input field "${field.name}" is not sent upstream`);
  }

  const outputs = new Map(op.output.map((f) => [f.path, f]));
  const seen = new Set<string>();
  for (const f of m.response.fields) {
    const target = outputs.get(f.to);
    if (!target) problems.push(`response maps to unknown output field "${f.to}"`);
    if (seen.has(f.to)) problems.push(`output field "${f.to}" mapped twice`);
    seen.add(f.to);
    if (typeof f.from !== 'string' || !POINTER.test(f.from)) problems.push(`"${f.from}" is not a valid JSON Pointer`);
    if (!TRANSFORMS.includes(f.transform)) problems.push(`transform "${f.transform}" is not allowed`);
    else if (target && !transformProduces(f.transform, target.type)) {
      problems.push(`transform "${f.transform}" cannot produce ${target.type} for "${f.to}"`);
    }
    if (target?.type === 'list') {
      const items = new Map((target.itemFields ?? []).map((it) => [it.path, it]));
      const seenItems = new Set<string>();
      if (!Array.isArray(f.each) || f.each.length === 0) problems.push(`list "${f.to}" needs element mappings`);
      for (const e of f.each ?? []) {
        const it = items.get(e.to);
        if (!it) problems.push(`"${f.to}" maps unknown element field "${e.to}"`);
        if (seenItems.has(e.to)) problems.push(`element field "${f.to}.${e.to}" mapped twice`);
        seenItems.add(e.to);
        if (typeof e.from !== 'string' || !POINTER.test(e.from)) problems.push(`"${e.from}" is not a valid JSON Pointer`);
        if (!TRANSFORMS.includes(e.transform) || e.transform === 'list') problems.push(`element transform "${e.transform}" is not allowed`);
        else if (it && !transformProduces(e.transform, it.type))
          problems.push(`transform "${e.transform}" cannot produce ${it.type} for "${f.to}.${e.to}"`);
      }
      for (const it of target.itemFields ?? []) {
        if (it.required && !seenItems.has(it.path)) problems.push(`required element field "${f.to}.${it.path}" is not mapped`);
      }
    } else if (f.each) problems.push(`"${f.to}" is not a list`);
  }
  for (const field of op.output) {
    if (field.required && !seen.has(field.path)) problems.push(`required output field "${field.path}" is not mapped`);
  }
  return problems;
}

function transformProduces(t: Transform, type: FieldType): boolean {
  switch (type) {
    case 'list':
      return t === 'list';
    case 'number':
      return t === 'number_strict' || t === 'number_from_string' || t === 'int_strict' || t === 'int_from_string';
    case 'string':
      return t === 'string' || t === 'string_from_number';
    case 'integer':
      return t === 'int_strict' || t === 'int_from_string';
    case 'boolean':
      return t === 'boolean';
    case 'datetime':
      return t === 'iso_datetime' || t === 'unix_seconds' || t === 'unix_millis';
    case 'url':
      return t === 'url_https';
    default:
      return false;
  }
}

/** Build the upstream request. Values are encoded, never interpolated into code. */
export function buildUpstreamRequest(mapping: AdapterMapping, endpoint: EndpointShape, input: Record<string, string>): UpstreamRequest {
  let path = endpoint.path;
  const query = new URLSearchParams();
  const headers: Record<string, string> = { accept: 'application/json', ...endpoint.staticHeaders };
  const body: Record<string, string> = {};
  for (const p of mapping.request.params) {
    const value = input[p.from];
    if (value === undefined) continue; // optional input not supplied (required ones are validated earlier)
    if (p.in === 'path') {
      const token = `{${p.name}}`;
      if (!path.includes(token)) throw new MappingError(`path has no ${token} placeholder`);
      path = path.split(token).join(encodeURIComponent(value));
    } else if (p.in === 'query') query.append(p.name, value);
    else if (p.in === 'header') headers[p.name.toLowerCase()] = value;
    else body[p.name] = value;
  }
  if (/\{[^}]*\}/.test(path)) throw new MappingError('unfilled path placeholder');
  const url = new URL(endpoint.baseUrl);
  // Path is appended to the allowlisted origin; it can never change the host.
  url.pathname = (url.pathname.replace(/\/$/, '') + path).replace(/\/{2,}/g, '/');
  url.search = query.toString();
  const req: UpstreamRequest = { method: endpoint.method, url: url.toString(), headers };
  if (endpoint.method === 'POST') {
    req.headers['content-type'] = 'application/json';
    req.body = JSON.stringify(body);
  }
  return req;
}

export function readPointer(doc: unknown, pointer: string): unknown {
  let node: unknown = doc;
  for (const raw of pointer.split('/').slice(1)) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (node === null || typeof node !== 'object') return undefined;
    if (Array.isArray(node)) {
      if (!/^(0|[1-9][0-9]*)$/.test(key)) return undefined;
      node = node[Number(key)];
    } else {
      if (!Object.prototype.hasOwnProperty.call(node, key)) return undefined;
      node = (node as Record<string, unknown>)[key];
    }
  }
  return node;
}

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/;

function toIso(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(ms) || Number.isNaN(d.getTime())) throw new MappingError('invalid timestamp');
  return d.toISOString();
}

export function applyTransform(t: Transform, value: unknown): unknown {
  switch (t) {
    case 'string':
      if (typeof value !== 'string') throw new MappingError('expected string');
      return value;
    case 'string_from_number':
      if (typeof value === 'string') return value;
      if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
      throw new MappingError('expected string or safe integer');
    case 'int_strict':
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new MappingError('expected nonnegative integer');
      return value;
    case 'int_from_string':
      if (typeof value === 'number') return applyTransform('int_strict', value);
      if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,15})$/.test(value)) throw new MappingError('expected integer string');
      return applyTransform('int_strict', Number(value));
    case 'boolean':
      if (typeof value !== 'boolean') throw new MappingError('expected boolean');
      return value;
    case 'iso_datetime':
      if (typeof value !== 'string' || !ISO_WITH_ZONE.test(value)) throw new MappingError('expected ISO 8601 with timezone');
      return toIso(Date.parse(value));
    case 'unix_seconds':
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new MappingError('expected unix seconds');
      return toIso(value * 1000);
    case 'unix_millis':
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new MappingError('expected unix millis');
      return toIso(value);
    case 'number_strict':
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new MappingError('expected number');
      return value;
    case 'number_from_string':
      if (typeof value === 'number') return applyTransform('number_strict', value);
      if (typeof value !== 'string' || !/^-?(0|[1-9][0-9]{0,14})(\.[0-9]{1,8})?$/.test(value)) throw new MappingError('expected decimal string');
      return Number(value);
    case 'list':
      throw new MappingError('lists are mapped by applyResponseMapping');
    case 'url_https': {
      if (typeof value !== 'string') throw new MappingError('expected URL string');
      let u: URL;
      try {
        u = new URL(value);
      } catch {
        throw new MappingError('invalid URL');
      }
      if (u.protocol !== 'https:') throw new MappingError('URL must be https');
      return u.toString();
    }
  }
}

/**
 * Map an upstream payload into the canonical `data` object. Unmapped or
 * missing optional fields are null, never 0 or "" or a guess.
 */
export function applyResponseMapping(mapping: AdapterMapping, op: OperationDefinition, payload: unknown): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const set = (path: string, value: unknown) => {
    const parts = path.split('.');
    let node = data;
    for (const part of parts.slice(0, -1)) {
      node[part] ??= {};
      node = node[part] as Record<string, unknown>;
    }
    node[parts[parts.length - 1]] = value;
  };
  for (const field of op.output) set(field.path, null);
  for (const f of mapping.response.fields) {
    const raw = readPointer(payload, f.from);
    if (raw === undefined || raw === null) continue;
    if (f.transform === 'list') {
      if (!Array.isArray(raw)) throw new MappingError(`${f.to}: expected an array`);
      const target = op.output.find((o) => o.path === f.to);
      set(
        f.to,
        raw.slice(0, MAX_LIST_ITEMS).map((el, i) => {
          const item: Record<string, unknown> = Object.fromEntries((target?.itemFields ?? []).map((it) => [it.path, null]));
          for (const e of f.each ?? []) {
            const v = readPointer(el, e.from);
            if (v === undefined || v === null) continue;
            try {
              item[e.to] = applyTransform(e.transform, v);
            } catch (error) {
              throw new MappingError(`${f.to}[${i}].${e.to}: ${(error as Error).message}`);
            }
          }
          for (const it of target?.itemFields ?? []) {
            if (it.required && (item[it.path] === null || item[it.path] === '')) throw new MappingError(`${f.to}[${i}].${it.path} is required`);
          }
          return item;
        }),
      );
      continue;
    }
    try {
      set(f.to, applyTransform(f.transform, raw));
    } catch (error) {
      throw new MappingError(`${f.to}: ${(error as Error).message}`);
    }
  }
  return data;
}
