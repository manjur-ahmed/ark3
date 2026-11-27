// Canonical operations: the stable contracts customers call. A published
// version is never edited; a breaking change is a new version.

export type FieldType = 'string' | 'integer' | 'boolean' | 'datetime' | 'url';

export interface OutputField {
  /** Dotted path in the canonical `data` object, e.g. author.username */
  path: string;
  type: FieldType;
  required: boolean;
  description: string;
  /** The output must equal this input field (identity match). */
  identityOf?: string;
  caseInsensitive?: boolean;
}

export interface InputField {
  name: string;
  pattern: RegExp;
  description: string;
  example: string;
}

export interface OperationDefinition {
  slug: string; // instagram.get_post
  version: string; // 1.0
  functionSlug: string; // default slug inside a group: get_post
  title: string;
  /** Exactly these fields, all required (one supported identifier per operation in the MVP). */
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
    if (typeof v !== 'string') return { ok: false, message: `${field.name} is required and must be a string` };
    if (!field.pattern.test(v)) return { ok: false, message: `${field.name} is not in a supported format` };
    value[field.name] = v;
  }
  return { ok: true, value };
}

/** JSON Schema 2020-12 rendering, for docs and the dashboard. */
export function outputJsonSchema(op: OperationDefinition): Record<string, unknown> {
  const root: any = { type: 'object', properties: {}, required: [] as string[] };
  const typeOf = (t: FieldType) =>
    t === 'integer'
      ? { type: 'integer', minimum: 0 }
      : t === 'boolean'
        ? { type: 'boolean' }
        : t === 'datetime'
          ? { type: 'string', format: 'date-time' }
          : t === 'url'
            ? { type: 'string', format: 'uri' }
            : { type: 'string' };
  for (const field of op.output) {
    const parts = field.path.split('.');
    let node = root;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        const base = typeOf(field.type);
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
