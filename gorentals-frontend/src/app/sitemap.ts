import { MetadataRoute } from 'next'
import { createClient } from '@supabase/supabase-js'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://gorentals-frontend.vercel.app'
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

  const sitemaps: MetadataRoute.Sitemap = [
    { url: baseUrl, lastModified: new Date(), changeFrequency: 'daily', priority: 1.0 },
    { url: `${baseUrl}/search`, lastModified: new Date(), changeFrequency: 'daily', priority: 0.8 },
    { url: `${baseUrl}/stores`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.7 }
  ]

  if (!supabaseUrl || !supabaseKey) {
    console.warn('[Sitemap] Supabase credentials missing');
    return sitemaps;
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseKey)

    // 1. Fetch listings
    const { data: listings } = await supabase
      .from('listings')
      .select('id, updated_at')
      .eq('is_published', true)
      .eq('is_available', true)

    if (listings) {
      listings.forEach((item) => {
        sitemaps.push({
          url: `${baseUrl}/listings/${item.id}`,
          lastModified: new Date(item.updated_at || Date.now()),
          changeFrequency: 'weekly',
          priority: 0.8
        })
      })
    }

    // 2. Fetch stores (users with user_type = OWNER)
    const { data: stores } = await supabase
      .from('users')
      .select('id, updated_at')
      .eq('user_type', 'OWNER')

    if (stores) {
      stores.forEach((store) => {
        sitemaps.push({
          url: `${baseUrl}/stores/${store.id}`,
          lastModified: new Date(store.updated_at || Date.now()),
          changeFrequency: 'weekly',
          priority: 0.6
        })
      })
    }
  } catch (e) {
    console.error('[Sitemap] Dynamic generation failed:', e)
  }

  return sitemaps
}
