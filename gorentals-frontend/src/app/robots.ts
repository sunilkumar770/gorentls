import { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.gorentls.com'
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/search', '/listings/', '/stores/', '/rent/', '/owner'],
      disallow: [
        '/admin/',
        '/dashboard/',
        '/owner/',
        '/checkout/',
        '/book/',
        '/api/',
        '/login',
        '/signup',
        '/payment/',
        '/my-rentals/',
        '/create-listing/',
        '/notifications/',
        '/subscribe/',
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
