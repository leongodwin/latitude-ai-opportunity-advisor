// Shared by the browser transport and the edge function. Public origins only.
export const primaryOrigin = 'https://latitude.graspai.co.uk'
export const boltOrigin = 'https://latitude-ai-opportun-uzcm.bolt.host'

export function isLatitudeOrigin(origin: string | null | undefined, configured?: string): origin is string {
  return !!origin && (origin === primaryOrigin || origin === boltOrigin || origin === configured)
}
