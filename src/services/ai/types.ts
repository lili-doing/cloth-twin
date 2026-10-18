import type {
  Category,
  CareQuote,
  Garment,
  MaterialReading,
  MaterialKind,
  OutfitSuggestion,
  ResaleQuote,
} from '../../types'

export interface MaterialInput {
  category: Category
  color: string
  pattern: string
  declared?: MaterialKind
}

export interface CareInput {
  garment: Pick<Garment, 'category' | 'spec' | 'issues'>
  urgency: 'standard' | 'express' | 'urgent'
}

export interface OutfitInput {
  garments: Garment[]
  limit?: number
}

export interface AiProvider {
  readonly id: string
  readonly label: string
  detectMaterial(input: MaterialInput): Promise<MaterialReading>
  quoteCare(input: CareInput): Promise<CareQuote>
  quoteResale(garment: Garment): Promise<ResaleQuote>
  suggestOutfits(input: OutfitInput): Promise<OutfitSuggestion[]>
}
