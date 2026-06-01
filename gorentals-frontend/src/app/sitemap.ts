import { MetadataRoute } from 'next'
import { createClient } from '@supabase/supabase-js'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.gorentls.com'
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

  // ── Static public pages ─────────────────────────────────────────────
  const entries: MetadataRoute.Sitemap = [
    { url: baseUrl, lastModified: new Date(), changeFrequency: 'daily', priority: 1.0 },
    { url: `${baseUrl}/search`, lastModified: new Date(), changeFrequency: 'daily', priority: 0.8 },
    { url: `${baseUrl}/stores`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.7 },
    { url: `${baseUrl}/pricing`, lastModified: new Date(), changeFrequency: 'monthly', priority: 0.6 },
    { url: `${baseUrl}/help`, lastModified: new Date(), changeFrequency: 'weekly', priority: 0.5 },
    { url: `${baseUrl}/privacy`, lastModified: new Date(), changeFrequency: 'monthly', priority: 0.3 },
    { url: `${baseUrl}/terms`, lastModified: new Date(), changeFrequency: 'monthly', priority: 0.3 },
  ]

  // ── Category-city landing pages ─────────────────────────────────────
  // Only include locations with confirmed active inventory to avoid
  // Google Doorway / Thin Content penalties on empty placeholder pages.
  const activeLandingPages = [
    { category: 'cars', city: 'hyderabad' },
  ]

  activeLandingPages.forEach(({ category, city }) => {
    entries.push({
      url: `${baseUrl}/rent/${category}/${city}`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.8,
    })
  })

  // TODO: Future dynamic expansion — query actual inventory distribution
  // to auto-populate landing pages only for cities with published listings.
  //
  // const { data: activeCities } = await supabase
  //   .from('listings')
  //   .select('category, city')
  //   .eq('is_published', true)
  //   .eq('is_available', true)
  //
  // const uniquePairs = new Set(
  //   activeCities?.map(l => `${l.category}|${l.city?.toLowerCase()}`) ?? []
  // )
  // uniquePairs.forEach(pair => {
  //   const [cat, city] = pair.split('|')
  //   entries.push({
  //     url: `${baseUrl}/rent/${cat}/${city}`,
  //     lastModified: new Date(),
  //     changeFrequency: 'daily',
  //     priority: 0.8,
  //   })
  // })

  // ── Dynamic entries from Supabase ───────────────────────────────────
  if (!supabaseUrl || !supabaseKey) {
    console.warn('[Sitemap] Supabase credentials missing — returning static entries only')
    return entries
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseKey)

    // Published listings
    const { data: listings } = await supabase
      .from('listings')
      .select('id, updated_at')
      .eq('is_published', true)
      .eq('is_available', true)

    if (listings) {
      listings.forEach((item) => {
        entries.push({
          url: `${baseUrl}/listings/${item.id}`,
          lastModified: new Date(item.updated_at || Date.now()),
          changeFrequency: 'weekly',
          priority: 0.8,
        })
      })
    }

    // Owner store profiles
    const { data: stores } = await supabase
      .from('users')
      .select('id, updated_at')
      .eq('user_type', 'OWNER')

    if (stores) {
      stores.forEach((store) => {
        entries.push({
          url: `${baseUrl}/stores/${store.id}`,
          lastModified: new Date(store.updated_at || Date.now()),
          changeFrequency: 'weekly',
          priority: 0.6,
        })
      })
    }
  } catch (e) {
    console.error('[Sitemap] Dynamic generation failed:', e)
  }

  return entries
}
