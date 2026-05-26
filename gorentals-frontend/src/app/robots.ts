import { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://gorentals-frontend.vercel.app'
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/search', '/listings/', '/stores/'],
      disallow: [
        '/dashboard/',
        '/owner/',
        '/checkout/',
        '/book/',
        '/api/',
        '/auth/',
        '/payment/'
      ]
    },
    sitemap: `${baseUrl}/sitemap.xml`
  }
}
