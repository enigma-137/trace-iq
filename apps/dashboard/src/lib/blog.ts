import type { Metadata } from 'next';

/** The `post` object each `src/app/blog/<slug>/page.mdx` exports. */
export type BlogPostMeta = {
  title: string;
  /** Shown on the blog index and used as the page's meta description. */
  description: string;
  /** Optional public URL or path to the article's social sharing image. */
  coverImage?: string;
  /** Intro paragraph under the post's title. */
  lede: string;
  /** Publication date, YYYY-MM-DD. */
  date: string;
  readTime: string;
  tag: string;
};

export type BlogPost = BlogPostMeta & { slug: string };

const SITE_URL = 'https://traceiq.run';

export function getBlogMetadata(post: Pick<BlogPostMeta, 'title' | 'description' | 'coverImage'>, slug: string): Metadata {
  const canonicalUrl = new URL(`/blog/${slug}`, SITE_URL).toString();
  const imageUrl = new URL(post.coverImage ?? '/og.png', SITE_URL).toString();

  return {
    title: post.title,
    description: post.description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: post.title,
      description: post.description,
      url: canonicalUrl,
      siteName: 'TraceIQ',
      type: 'article',
      images: [{ url: imageUrl, alt: post.title }]
    },
    twitter: {
      card: 'summary_large_image',
      title: post.title,
      description: post.description,
      images: [imageUrl]
    }
  };
}

export function formatPostDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** Newest first; posts on the same day keep a stable, alphabetical order. */
export function sortPosts(posts: BlogPost[]) {
  return [...posts].sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}
