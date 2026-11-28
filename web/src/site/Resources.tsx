import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { NotFound } from './Pages'
import { formatPostDate, POSTS, postBySlug } from './posts'

export function Resources() {
  const [featured, ...rest] = POSTS
  return (
    <div className="mx-auto max-w-6xl px-4 py-16">
      <p className="text-sm font-medium text-accent">Resources</p>
      <h1 className="font-display mt-2 text-4xl sm:text-5xl">Notes on reliable API routing</h1>
      <p className="mt-4 max-w-2xl text-ink-2">How ark3 works under the hood, and what we’ve learned about building on interchangeable third-party APIs.</p>

      <Link to={`/resources/${featured.slug}`} className="group mt-12 block rounded-3xl border border-line bg-surface p-8 transition hover:border-accent/50 sm:p-10">
        <p className="text-xs text-ink-3">
          {featured.tag} · {formatPostDate(featured.date)} · {featured.readMinutes} min read
        </p>
        <h2 className="font-display mt-3 max-w-3xl text-3xl leading-tight sm:text-4xl">{featured.title}</h2>
        <p className="mt-4 max-w-2xl leading-relaxed text-ink-2">{featured.summary}</p>
        <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-accent">
          Read article <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
        </span>
      </Link>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {rest.map((p) => (
          <Link key={p.slug} to={`/resources/${p.slug}`} className="group flex flex-col rounded-2xl border border-line bg-surface p-6 transition hover:border-accent/50">
            <p className="text-xs text-ink-3">
              {p.tag} · {formatPostDate(p.date)} · {p.readMinutes} min read
            </p>
            <h2 className="mt-3 text-xl font-semibold tracking-tight">{p.title}</h2>
            <p className="mt-3 flex-1 text-[15px] leading-relaxed text-ink-2">{p.summary}</p>
            <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-accent">
              Read article <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}

export function ResourcePost() {
  const { slug } = useParams<{ slug: string }>()
  const post = postBySlug(slug)
  if (!post) return <NotFound />
  const others = POSTS.filter((p) => p.slug !== post.slug)
  return (
    <article className="mx-auto max-w-3xl px-4 py-16">
      <Link to="/resources" className="inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> All resources
      </Link>
      <p className="mt-8 text-xs text-ink-3">
        {post.tag} · {formatPostDate(post.date)} · {post.readMinutes} min read
      </p>
      <h1 className="font-display mt-3 text-4xl leading-tight sm:text-5xl">{post.title}</h1>
      <p className="mt-5 text-lg leading-relaxed text-ink-2">{post.summary}</p>
      <div className="mt-10 border-t border-line pt-10 text-[16px] leading-relaxed text-ink-2 [&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.9em] [&_code]:text-ink [&_h2]:mt-10 [&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-ink [&_li]:mt-2 [&_p]:mt-4 [&_strong]:text-ink [&_ul]:mt-4 [&_ul]:list-disc [&_ul]:pl-6">
        {post.body}
      </div>
      <div className="mt-16 border-t border-line pt-8">
        <p className="text-sm font-medium text-ink-3">Keep reading</p>
        <ul className="mt-4 space-y-3">
          {others.map((p) => (
            <li key={p.slug}>
              <Link to={`/resources/${p.slug}`} className="font-medium hover:text-accent">
                {p.title}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </article>
  )
}
