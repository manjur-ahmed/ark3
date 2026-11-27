// Internal mapping templates. These are implementation details that speed up
// mapping for endpoints a customer has imported. They are never listed,
// browsable or exposed as a catalogue, and never imply the customer has
// access to anything. The only templates here describe the synthetic mock
// upstreams in api/mock/server.mjs; there are no real-provider templates.

import { AdapterMapping } from './mapping';

export interface MappingTemplate {
  key: string;
  operation: string;
  operationVersion: string;
  mapping: AdapterMapping;
  /** Synthetic fixture used to validate the mapping before approval. */
  fixture: { input: Record<string, string>; response: unknown };
}

export const TEMPLATES: MappingTemplate[] = [
  {
    key: 'mock.provider_a.post',
    operation: 'instagram.get_post',
    operationVersion: '1.0',
    mapping: {
      request: { params: [{ from: 'shortcode', in: 'query', name: 'code' }] },
      response: {
        fields: [
          { from: '/result/id', to: 'id', transform: 'string_from_number' },
          { from: '/result/shortcode', to: 'shortcode', transform: 'string' },
          { from: '/result/caption', to: 'caption', transform: 'string' },
          { from: '/result/likes', to: 'like_count', transform: 'int_strict' },
          { from: '/result/comments', to: 'comment_count', transform: 'int_strict' },
          { from: '/result/taken_at', to: 'published_at', transform: 'unix_seconds' },
          { from: '/result/owner/username', to: 'author.username', transform: 'string' },
        ],
      },
    },
    fixture: {
      input: { shortcode: 'fixture001' },
      response: {
        result: {
          id: 1001,
          shortcode: 'fixture001',
          caption: 'Fixture caption',
          likes: 42,
          comments: 3,
          taken_at: 1767225600,
          owner: { username: 'fixture_user' },
        },
      },
    },
  },
  {
    key: 'mock.provider_a.profile',
    operation: 'instagram.get_profile',
    operationVersion: '1.0',
    mapping: {
      request: { params: [{ from: 'username', in: 'query', name: 'username' }] },
      response: {
        fields: [
          { from: '/result/username', to: 'username', transform: 'string' },
          { from: '/result/full_name', to: 'display_name', transform: 'string' },
          { from: '/result/biography', to: 'bio', transform: 'string' },
          { from: '/result/followers', to: 'follower_count', transform: 'int_strict' },
          { from: '/result/following', to: 'following_count', transform: 'int_strict' },
          { from: '/result/posts', to: 'post_count', transform: 'int_strict' },
          { from: '/result/is_private', to: 'is_private', transform: 'boolean' },
        ],
      },
    },
    fixture: {
      input: { username: 'fixture_user' },
      response: {
        result: { username: 'fixture_user', full_name: 'Fixture User', biography: 'Bio', followers: 10, following: 2, posts: 5, is_private: false },
      },
    },
  },
  {
    key: 'mock.provider_b.post',
    operation: 'instagram.get_post',
    operationVersion: '1.0',
    mapping: {
      request: { params: [{ from: 'shortcode', in: 'path', name: 'shortcode' }] },
      response: {
        fields: [
          { from: '/data/code', to: 'shortcode', transform: 'string' },
          { from: '/data/text', to: 'caption', transform: 'string' },
          { from: '/data/like_count', to: 'like_count', transform: 'int_strict' },
          { from: '/data/comment_count', to: 'comment_count', transform: 'int_strict' },
          { from: '/data/timestamp', to: 'published_at', transform: 'iso_datetime' },
          { from: '/data/user/handle', to: 'author.username', transform: 'string' },
        ],
      },
    },
    fixture: {
      input: { shortcode: 'fixture001' },
      response: {
        data: {
          code: 'fixture001',
          text: 'Fixture caption',
          like_count: 42,
          comment_count: null,
          timestamp: '2026-01-01T00:00:00Z',
          user: { handle: 'fixture_user' },
        },
      },
    },
  },
  {
    key: 'mock.provider_c.profile',
    operation: 'instagram.get_profile',
    operationVersion: '1.0',
    mapping: {
      request: { params: [{ from: 'username', in: 'query', name: 'user' }] },
      response: {
        fields: [
          { from: '/user/name', to: 'username', transform: 'string' },
          { from: '/user/display', to: 'display_name', transform: 'string' },
          { from: '/user/bio', to: 'bio', transform: 'string' },
          { from: '/user/stats/followers', to: 'follower_count', transform: 'int_from_string' },
          { from: '/user/stats/following', to: 'following_count', transform: 'int_from_string' },
          { from: '/user/stats/media', to: 'post_count', transform: 'int_from_string' },
          { from: '/user/url', to: 'public_profile_url', transform: 'url_https' },
          { from: '/user/private', to: 'is_private', transform: 'boolean' },
        ],
      },
    },
    fixture: {
      input: { username: 'fixture_user' },
      response: {
        user: {
          name: 'fixture_user',
          display: 'Fixture User',
          bio: null,
          stats: { followers: '10', following: '2', media: '5' },
          url: 'https://example.com/fixture_user',
          private: false,
        },
      },
    },
  },
  {
    key: 'mock.provider_d.post',
    operation: 'instagram.get_post',
    operationVersion: '1.0',
    mapping: {
      request: { params: [{ from: 'shortcode', in: 'body', name: 'shortcode' }] },
      response: {
        fields: [
          { from: '/post/shortcode', to: 'shortcode', transform: 'string' },
          { from: '/post/caption', to: 'caption', transform: 'string' },
          { from: '/post/likes', to: 'like_count', transform: 'int_from_string' },
          { from: '/post/posted_ms', to: 'published_at', transform: 'unix_millis' },
          { from: '/post/author', to: 'author.username', transform: 'string' },
        ],
      },
    },
    fixture: {
      input: { shortcode: 'fixture001' },
      response: { post: { shortcode: 'fixture001', caption: 'Fixture caption', likes: '42', posted_ms: 1767225600000, author: 'fixture_user' } },
    },
  },
  {
    key: 'mock.provider_t.video',
    operation: 'tiktok.get_video',
    operationVersion: '1.0',
    mapping: {
      request: { params: [{ from: 'video_id', in: 'query', name: 'id' }] },
      response: {
        fields: [
          { from: '/aweme/aweme_id', to: 'id', transform: 'string' },
          { from: '/aweme/desc', to: 'description', transform: 'string' },
          { from: '/aweme/stats/play', to: 'play_count', transform: 'int_strict' },
          { from: '/aweme/stats/digg', to: 'like_count', transform: 'int_strict' },
          { from: '/aweme/create_time', to: 'published_at', transform: 'unix_seconds' },
          { from: '/aweme/author/unique_id', to: 'author.username', transform: 'string' },
        ],
      },
    },
    fixture: {
      input: { video_id: '7000000000000000001' },
      response: {
        aweme: {
          aweme_id: '7000000000000000001',
          desc: 'Fixture',
          stats: { play: 100, digg: 9 },
          create_time: 1767225600,
          author: { unique_id: 'fixture_user' },
        },
      },
    },
  },
];

export const templateByKey = (key: string | null | undefined) => TEMPLATES.find((t) => t.key === key);
