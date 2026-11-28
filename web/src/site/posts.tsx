import type { ReactNode } from 'react'

export interface Post {
  slug: string
  title: string
  summary: string
  date: string // ISO date
  tag: string
  readMinutes: number
  body: ReactNode
}

// Articles describe how ark3 actually works. No invented customers, numbers
// or benchmarks.
export const POSTS: Post[] = [
  {
    slug: 'http-200-is-not-success',
    title: 'Why HTTP 200 isn’t the same as success',
    summary: 'A provider can answer “OK” and still hand you the wrong post, an empty body or a count that says “lots”. Here’s how ark3 decides a response is actually valid.',
    date: '2026-11-28',
    tag: 'Reliability',
    readMinutes: 4,
    body: (
      <>
        <p>
          Most API gateways treat a 200 status as success and anything else as failure. With interchangeable data APIs that’s not enough. Some of
          the most damaging failures arrive with a perfectly healthy status code.
        </p>
        <h2>Failures that look like success</h2>
        <ul>
          <li>An empty body, or an object with none of the fields you asked for.</li>
          <li>The wrong item entirely: you asked for one post and got another.</li>
          <li>Types that changed quietly: a like count of <code>"lots"</code>, or a number that arrives as a string after a provider update.</li>
          <li>A renamed field after maintenance, so your parser silently reads nothing.</li>
        </ul>
        <h2>What ark3 checks instead</h2>
        <p>
          Every group function has a versioned contract. When a provider responds, ark3 maps the response into that contract and checks it before
          your app ever sees it:
        </p>
        <ul>
          <li>
            <strong>Identity:</strong> the item returned must be the one you asked for, e.g. the shortcode must match.
          </li>
          <li>
            <strong>Required fields:</strong> anything the contract marks as required has to be present.
          </li>
          <li>
            <strong>Strict types:</strong> counts must be nonnegative integers and timestamps real dates. Nothing is coerced loosely.
          </li>
          <li>
            <strong>Honest gaps:</strong> optional fields a provider doesn’t supply stay <code>null</code>, never a guessed zero.
          </li>
        </ul>
        <p>
          If a response fails any of these, ark3 treats it exactly like a timeout: it counts against that provider’s health and the request moves to
          the next eligible API in the group, within the attempt and time budget you set.
        </p>
        <h2>Why it matters</h2>
        <p>
          A wrong-but-plausible answer is worse than an error, because nothing alerts you. Validating the content, not just the status, is what
          turns “we have a backup provider” into “our users never saw the bad response”.
        </p>
      </>
    ),
  },
  {
    slug: 'a-reseller-is-not-a-backup',
    title: 'Failure domains: why a reseller isn’t a backup',
    summary: 'Two listings on two marketplaces can be the same supplier underneath. If one goes down, so does the other. Real redundancy means independent failure domains.',
    date: '2026-11-28',
    tag: 'Architecture',
    readMinutes: 3,
    body: (
      <>
        <p>
          It’s common for the same underlying data supplier to appear on more than one API marketplace, sometimes under different names. On paper
          you have two providers. In practice, when that supplier has an outage, both of your “providers” fail together.
        </p>
        <h2>Count failure domains, not listings</h2>
        <p>
          ark3 records the actual supplier behind every imported API, and groups them into failure domains. A function only counts as redundant when
          at least two <em>independent</em> failure domains can serve it right now.
        </p>
        <ul>
          <li>
            <strong>Redundant:</strong> two or more independent providers are healthy and eligible.
          </li>
          <li>
            <strong>Single provider:</strong> only one failure domain can serve it, so there’s no real fallback.
          </li>
          <li>
            <strong>Degraded:</strong> some providers are currently out, for example with an open circuit breaker or a rate-limit cooldown.
          </li>
        </ul>
        <h2>What you see</h2>
        <p>
          Each group shows this readiness per function, and warns you when a function loses its backup. ark3 never buys a subscription for you, so
          the fix is always in your hands: connect another independent provider you already use, or arrange one.
        </p>
      </>
    ),
  },
  {
    slug: 'how-ark3-handles-your-api-keys',
    title: 'Bring your own key: how ark3 handles your API keys',
    summary: 'ark3 never owns upstream accounts. Every call runs on your key and your plan. Here’s exactly where your key lives and where it never goes.',
    date: '2026-11-28',
    tag: 'Security',
    readMinutes: 3,
    body: (
      <>
        <p>
          ark3 is a routing layer, not a reseller. We hold no upstream accounts of our own, so every request to a marketplace API is made with your
          credentials, against your subscription, on your bill.
        </p>
        <h2>Where your key lives</h2>
        <ul>
          <li>Your key is encrypted at rest, per credential, as soon as you connect an account.</li>
          <li>It’s only decrypted at the moment a request is sent, and added to that request after the mapping step.</li>
          <li>In the dashboard you only ever see it masked, as the last four characters.</li>
        </ul>
        <h2>Where it never goes</h2>
        <ul>
          <li>Logs, traces or analytics.</li>
          <li>API responses, including error messages.</li>
          <li>AI models. Mapping work only ever sees documentation and redacted samples.</li>
          <li>Any other customer’s requests. Credentials are never shared across workspaces.</li>
        </ul>
        <h2>Revoking access</h2>
        <p>
          Remove a connection and its key is deleted, and every API it powered stops receiving requests immediately, in every group. Your gateway
          keys for calling ark3 are separate: they’re shown once, stored only as a hash, and can be scoped to specific groups or revoked at any time.
        </p>
      </>
    ),
  },
]

export const postBySlug = (slug: string | undefined) => POSTS.find((p) => p.slug === slug)

export const formatPostDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
