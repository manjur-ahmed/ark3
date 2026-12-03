// Canonical operations: the stable contracts customers call. A published
// version is never edited; a breaking change is a new version.

export type ScalarType = 'string' | 'integer' | 'number' | 'boolean' | 'datetime' | 'url';
export type FieldType = ScalarType | 'list';

/** A field inside each element of a list output (one level, scalars only). */
export interface ItemField {
  path: string;
  type: ScalarType;
  required: boolean;
  description: string;
}

export interface OutputField {
  /** Dotted path in the canonical `data` object, e.g. author.username */
  path: string;
  type: FieldType;
  required: boolean;
  description: string;
  /** The output must equal this input field (identity match). */
  identityOf?: string;
  caseInsensitive?: boolean;
  /** For type 'list': the shape of each element. */
  itemFields?: ItemField[];
}

export interface InputField {
  name: string;
  pattern: RegExp;
  description: string;
  example: string;
  /** Defaults to true. Optional inputs may be omitted by the caller. */
  required?: boolean;
}

export interface OperationDefinition {
  slug: string; // instagram.get_post
  version: string; // 1.0
  functionSlug: string; // default slug inside a group: get_post
  title: string;
  /** Only these fields; required ones must be present. */
  input: InputField[];
  output: OutputField[];
  capabilities: Record<string, boolean>;
}

export const OPERATIONS: OperationDefinition[] = [
  {
    slug: 'instagram.get_post',
    version: '1.0',
    functionSlug: 'get_post',
    title: 'Get a public Instagram post',
    input: [
      {
        name: 'shortcode',
        pattern: /^[A-Za-z0-9_-]{5,64}$/,
        description: 'Post shortcode (the part after /p/ in the post URL)',
        example: 'example123',
      },
    ],
    output: [
      { path: 'id', type: 'string', required: false, description: 'Provider-reported post ID' },
      { path: 'shortcode', type: 'string', required: true, description: 'Post shortcode', identityOf: 'shortcode' },
      { path: 'caption', type: 'string', required: false, description: 'Caption text' },
      { path: 'like_count', type: 'integer', required: false, description: 'Like count (nonnegative)' },
      { path: 'comment_count', type: 'integer', required: false, description: 'Comment count (nonnegative)' },
      { path: 'published_at', type: 'datetime', required: false, description: 'Publish time, UTC ISO 8601' },
      { path: 'author.username', type: 'string', required: true, description: 'Author username' },
    ],
    capabilities: { post: true, reel: false, media: false, pagination: false },
  },
  {
    slug: 'instagram.get_profile',
    version: '1.0',
    functionSlug: 'get_profile',
    title: 'Get a public Instagram profile',
    input: [
      {
        name: 'username',
        pattern: /^[A-Za-z0-9._]{1,30}$/,
        description: 'Instagram username without the @',
        example: 'example',
      },
    ],
    output: [
      { path: 'username', type: 'string', required: true, description: 'Username', identityOf: 'username', caseInsensitive: true },
      { path: 'display_name', type: 'string', required: false, description: 'Display name' },
      { path: 'bio', type: 'string', required: false, description: 'Profile biography' },
      { path: 'follower_count', type: 'integer', required: false, description: 'Followers (nonnegative)' },
      { path: 'following_count', type: 'integer', required: false, description: 'Following (nonnegative)' },
      { path: 'post_count', type: 'integer', required: false, description: 'Posts (nonnegative)' },
      { path: 'public_profile_url', type: 'url', required: false, description: 'Public profile URL' },
      { path: 'is_private', type: 'boolean', required: false, description: 'Whether the profile is private' },
    ],
    capabilities: { profile: true, pagination: false },
  },
  {
    slug: 'tiktok.get_video',
    version: '1.0',
    functionSlug: 'get_video',
    title: 'Get a public TikTok video',
    input: [{ name: 'video_id', pattern: /^[0-9]{5,25}$/, description: 'Numeric video ID', example: '7000000000000000001' }],
    output: [
      { path: 'id', type: 'string', required: true, description: 'Video ID', identityOf: 'video_id' },
      { path: 'description', type: 'string', required: false, description: 'Video description' },
      { path: 'play_count', type: 'integer', required: false, description: 'Plays (nonnegative)' },
      { path: 'like_count', type: 'integer', required: false, description: 'Likes (nonnegative)' },
      { path: 'published_at', type: 'datetime', required: false, description: 'Publish time, UTC ISO 8601' },
      { path: 'author.username', type: 'string', required: true, description: 'Author username' },
    ],
    capabilities: { video: true, pagination: false },
  },
];

export function getOperation(slug: string, version: string): OperationDefinition | undefined {
  return OPERATIONS.find((o) => o.slug === slug && o.version === version);
}

export function latestOperation(slug: string): OperationDefinition | undefined {
  return OPERATIONS.filter((o) => o.slug === slug).sort((a, b) => b.version.localeCompare(a.version))[0];
}

export type InputCheck = { ok: true; value: Record<string, string> } | { ok: false; message: string };

/** Strict input validation: exactly the declared fields, all strings matching their patterns. */
export function validateInput(op: OperationDefinition, body: unknown): InputCheck {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object' };
  }
  const record = body as Record<string, unknown>;
  const allowed = new Set(op.input.map((f) => f.name));
  const extra = Object.keys(record).filter((k) => !allowed.has(k));
  if (extra.length) return { ok: false, message: `Unsupported field(s): ${extra.join(', ')}` };
  const value: Record<string, string> = {};
  for (const field of op.input) {
    const v = record[field.name];
    if (v === undefined && field.required === false) continue;
    if (typeof v !== 'string') return { ok: false, message: `${field.name} is required and must be a string` };
    if (!field.pattern.test(v)) return { ok: false, message: `${field.name} is not in a supported format` };
    value[field.name] = v;
  }
  return { ok: true, value };
}

/** JSON Schema 2020-12 rendering, for docs and the dashboard. */
export function outputJsonSchema(op: OperationDefinition): Record<string, unknown> {
  const root: any = { type: 'object', properties: {}, required: [] as string[] };
  const typeOf = (t: FieldType, itemFields?: ItemField[]): any =>
    t === 'list'
      ? {
          type: 'array',
          items: {
            type: 'object',
            properties: Object.fromEntries(
              (itemFields ?? []).map((f) => [
                f.path,
                { ...typeOf(f.type), ...(f.required ? {} : { type: [typeOf(f.type).type, 'null'] }), description: f.description },
              ]),
            ),
            required: (itemFields ?? []).filter((f) => f.required).map((f) => f.path),
          },
        }
      : t === 'integer'
        ? { type: 'integer', minimum: 0 }
        : t === 'number'
          ? { type: 'number' }
          : t === 'boolean'
            ? { type: 'boolean' }
            : t === 'datetime'
              ? { type: 'string', format: 'date-time' }
              : t === 'url'
                ? { type: 'string', format: 'uri' }
                : { type: 'string' };
  for (const field of op.output) {
    // Older contracts may nest a field under a list or scalar field; that can't be described, so it's left out.
    if (nestedUnderField(field.path, op.output)) continue;
    const parts = field.path.split('.');
    let node = root;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        const base = typeOf(field.type, field.itemFields);
        node.properties[part] = field.required
          ? { ...base, description: field.description }
          : { ...base, type: [base.type, 'null'], description: field.description };
        if (field.required) node.required.push(part);
      } else {
        node.properties[part] ??= { type: 'object', properties: {}, required: [] };
        if (field.required && !node.required.includes(part)) node.required.push(part);
        node = node.properties[part];
      }
    });
  }
  return root;
}

/** Nested under another output field that isn't an object (e.g. "size_groups.sizes" when "size_groups" is a list). */
export function nestedUnderField(path: string, all: Array<{ path: string }>): boolean {
  return all.some((p) => p.path !== path && path.startsWith(`${p.path}.`));
}

export function inputJsonSchema(op: OperationDefinition): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: op.input.map((f) => f.name),
    properties: Object.fromEntries(
      op.input.map((f) => [f.name, { type: 'string', pattern: f.pattern.source, description: f.description, examples: [f.example] }]),
    ),
  };
}

// ---------------------------------------------------------------------------
// Workspace-defined (custom) operations. Stored as data; input patterns are
// never taken from the AI: every custom input is a bounded printable string.
// ---------------------------------------------------------------------------

// eslint-disable-next-line no-control-regex -- rejecting control characters is the point
const CUSTOM_INPUT_PATTERN = /^[^ -]{1,500}$/;
const SCALARS: ScalarType[] = ['string', 'integer', 'number', 'boolean', 'datetime', 'url'];
const PATH_RE = /^[a-z][a-z0-9_]{0,40}(.[a-z][a-z0-9_]{0,40}){0,2}$/;
const NAME_RE = /^[a-z][a-z0-9_]{0,40}$/;

export interface CustomOperationRow {
  slug: string;
  version: string;
  title: string;
  function_slug: string;
  input: Array<{ name: string; description: string; example: string; required: boolean }>;
  output: Array<{ path: string; type: FieldType; required: boolean; description: string; itemFields?: ItemField[] }>;
}

/** Structural checks for an AI- or customer-defined operation. Returns problems (empty = ok). */
export function validateCustomOperation(row: CustomOperationRow): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9]+(_[a-z0-9]+)*.[a-z0-9]+(_[a-z0-9]+)*$/.test(row.slug)) problems.push(`slug "${row.slug}" is invalid`);
  if (!/^[a-z0-9]+(_[a-z0-9]+)*$/.test(row.function_slug)) problems.push(`function slug "${row.function_slug}" is invalid`);
  if (!row.input?.length || row.input.length > 12) problems.push('needs 1 to 12 input fields');
  if (!row.output?.length || row.output.length > 40) problems.push('needs 1 to 40 output fields');
  const names = new Set<string>();
  for (const f of row.input ?? []) {
    if (!NAME_RE.test(f.name)) problems.push(`input "${f.name}" is not a valid name`);
    if (names.has(f.name)) problems.push(`input "${f.name}" repeated`);
    names.add(f.name);
  }
  if (!(row.input ?? []).some((f) => f.required)) problems.push('at least one input must be required');
  const paths = new Set<string>();
  for (const f of row.output ?? []) {
    if (!PATH_RE.test(f.path)) problems.push(`output "${f.path}" is not a valid path`);
    if (paths.has(f.path)) problems.push(`output "${f.path}" repeated`);
    if (nestedUnderField(f.path, row.output)) problems.push(`output "${f.path}" is nested under another field`);
    paths.add(f.path);
    if (f.type === 'list') {
      if (!f.itemFields?.length || f.itemFields.length > 25) problems.push(`list "${f.path}" needs 1 to 25 item fields`);
      for (const it of f.itemFields ?? []) {
        if (!NAME_RE.test(it.path)) problems.push(`item field "${it.path}" is not a valid name`);
        if (!SCALARS.includes(it.type)) problems.push(`item field "${it.path}" has an invalid type`);
      }
    } else if (!SCALARS.includes(f.type)) problems.push(`output "${f.path}" has an invalid type`);
  }
  return problems;
}

export function hydrateCustomOperation(row: CustomOperationRow): OperationDefinition {
  return {
    slug: row.slug,
    version: row.version,
    functionSlug: row.function_slug,
    title: row.title,
    input: row.input.map((f) => ({
      name: f.name,
      description: f.description,
      example: f.example,
      required: f.required,
      pattern: CUSTOM_INPUT_PATTERN,
    })),
    output: row.output.map((f) => ({ path: f.path, type: f.type, required: f.required, description: f.description, itemFields: f.itemFields })),
    capabilities: { custom: true },
  };
}

/** Built-in operations plus a workspace's custom ones. */
export class OperationCatalog {
  constructor(private readonly custom: OperationDefinition[]) {}
  all(): OperationDefinition[] {
    return [...OPERATIONS, ...this.custom];
  }
  get(slug: string, version: string): OperationDefinition | undefined {
    return getOperation(slug, version) ?? this.custom.find((o) => o.slug === slug && o.version === version);
  }
  latest(slug: string): OperationDefinition | undefined {
    return latestOperation(slug) ?? this.custom.filter((o) => o.slug === slug).sort((a, b) => b.version.localeCompare(a.version))[0];
  }
}

export async function loadCatalog(db: { many: (sql: string, params?: unknown[]) => Promise<any[]> }, workspaceId: string): Promise<OperationCatalog> {
  const rows = (await db.many(`select slug, version, title, function_slug, input, output from custom_operations where workspace_id = $1`, [
    workspaceId,
  ])) as CustomOperationRow[];
  return new OperationCatalog(rows.map(hydrateCustomOperation));
}
