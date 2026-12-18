import { GENERATED_REQUEST, PANEL_PRODUCTS, type SeedDeal } from './constants'

export function generatedInboundBody(contact: string, project: string): string {
  const request = GENERATED_REQUEST
  return `Hi Alex,\n\nCould you quote for the roof at ${project} in ${request.city}? We need standing seam steel panels for ${request.areaM2} m² of roof surface. The pitch is ${request.pitchDeg}°. Please include ${request.ridgeM} metres of matching ridge caps and delivery to site.\n\nLet me know how much extra material you allow for cuts.\n\nThanks,\n${contact}`
}

export function seedInboundBody(deal: SeedDeal): string {
  const ask = deal.areaM2 ? `We have ${deal.areaM2} m² of roof surface.` : 'We’re waiting for the final roof measurements.'
  const pitch = deal.pitchDeg ? ` The roof pitch is ${deal.pitchDeg}°.` : ' I’ll confirm the pitch tomorrow.'
  return `Hello Alex,\n\nCould you price ${PANEL_PRODUCTS[deal.panel].toLowerCase()} for ${deal.site}? ${ask}${pitch} Include ${deal.ridgeM} m of ridge caps and delivery to ${deal.city}.\n\nMany thanks,\n${deal.contact}`
}

export function customerReplyBody(contact: string, quoteNumber: string): string {
  const firstName = contact.split(' ')[0]
  return `Hi Alex,\n\nThanks for quote ${quoteNumber}. The price works for us. Could you confirm the earliest delivery date, and whether your driver can unload with a crane on site? We have limited space at the gate.\n\nBest regards,\n${firstName}`
}

export function excerptOf(body: string): string {
  const lines = body.split('\n').map((line) => line.trim()).filter(Boolean)
  return (lines[1] ?? lines[0] ?? '').slice(0, 160)
}
