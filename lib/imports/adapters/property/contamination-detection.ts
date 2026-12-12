/**
 * Detect and extract structured data from contaminated source fields.
 * The scraper sometimes includes extra text in floor, parking, and possession fields.
 *
 * Design principles:
 * - Always extract the structured value when possible
 * - Flag contamination as WARNING not ERROR (import continues)
 * - Preserve original text for manual review
 * - Use realistic thresholds: contamination = extra meaningful content beyond the parsed value
 */

export interface ContaminationResult<T = unknown> {
  extracted: T | null
  contaminated: boolean
  warning: string | null
  original: unknown
  // Structured details for review
  details?: {
    parsedPortion: string
    remainingText: string
    remainingMeaningful: boolean
  }
}

export interface FloorResult {
  floor: number
  totalFloors?: number
  suffix?: string
}

export interface ParkingResult {
  covered?: number
  open?: number
  total?: number
  visitor?: number
}

export interface PossessionResult {
  status: 'Ready To Move' | 'Under Construction' | 'New Launch' | 'Future Possession'
  targetDate?: string
  targetYear?: number
}

const POSSESSION_PATTERNS = [
  { re: /^ready\s+to\s+move$/i, status: 'Ready To Move' as const },
  { re: /^under\s+construction$/i, status: 'Under Construction' as const },
  { re: /^new\s+launch$/i, status: 'New Launch' as const },
  { re: /ready\s+to\s+move/i, status: 'Ready To Move' as const },
  { re: /under\s+construction/i, status: 'Under Construction' as const },
  { re: /new\s+launch/i, status: 'New Launch' as const },
  { re: /possession\s+(?:in|on|by)\s+(\d{4})/i, status: 'Future Possession' as const, extractYear: true },
  { re: /possession\s+(?:in|on|by)\s+(\w+\s+\d{4})/i, status: 'Future Possession' as const, extractDate: true },
  { re: /by\s+(\w+\s+\d{4})/i, status: 'Future Possession' as const, extractDate: true },
  { re: /by\s+(\d{4})/i, status: 'Future Possession' as const, extractYear: true },
  { re: /(\w+\s+\d{4})/i, status: 'Future Possession' as const, extractDate: true },
]

function isMeaningfulText(text: string): boolean {
  const cleaned = text.trim().replace(/[.,;:\-|/\\()[\]{}]/g, ' ')
  return cleaned.length >= 4 && /[a-z]{3,}/i.test(cleaned)
}

function getRemainingText(fullText: string, matchedPortion: string): string {
  const idx = fullText.toLowerCase().indexOf(matchedPortion.toLowerCase())
  if (idx === -1) return fullText
  const before = fullText.substring(0, idx)
  const after = fullText.substring(idx + matchedPortion.length)
  return (before + ' ' + after).trim()
}

export function extractFloor(value: unknown): ContaminationResult<FloorResult> {
  const original = value
  const text = String(value ?? '').trim()

  if (!text) {
    return { extracted: null, contaminated: false, warning: null, original }
  }

  // Pattern 1: "12th floor" or "12 floor" or "floor 12"
  let match = text.match(/^(?:floor\s+)?(\d+)(?:\s*(?:st|nd|rd|th))?\s*(?:floor|f\/f|\/f)?\s*(.*)$/i)
  if (match) {
    const floor = Number(match[1])
    const remainder = match[2]?.trim() || ''
    const remainingMeaningful = isMeaningfulText(remainder)

    const result: FloorResult = { floor }
    const totalFloorsMatch = text.match(/(?:of|out\s+of)\s+(\d+)/i)
    if (totalFloorsMatch) {
      result.totalFloors = Number(totalFloorsMatch[1])
    }
    if (remainder) result.suffix = remainder

    const contaminated = remainingMeaningful
    return {
      extracted: result,
      contaminated,
      warning: contaminated ? 'FLOOR_SOURCE_CONTAMINATED' : null,
      original,
      details: {
        parsedPortion: `${floor}${result.totalFloors ? ` of ${result.totalFloors}` : ''}${result.suffix ? ` (${result.suffix})` : ''}`,
        remainingText: remainder,
        remainingMeaningful,
      },
    }
  }

  // Pattern 2: Just a number at start
  match = text.match(/^(\d+)/)
  if (match) {
    const floor = Number(match[1])
    const remainder = text.substring(match[0].length).trim()
    const remainingMeaningful = isMeaningfulText(remainder)

    const contaminated = remainingMeaningful
    return {
      extracted: { floor },
      contaminated,
      warning: contaminated ? 'FLOOR_SOURCE_CONTAMINATED' : null,
      original,
      details: {
        parsedPortion: String(floor),
        remainingText: remainder,
        remainingMeaningful,
      },
    }
  }

  // Pattern 3: Unparseable text with meaningful content
  if (isMeaningfulText(text)) {
    return {
      extracted: null,
      contaminated: true,
      warning: 'FLOOR_UNPARSEABLE_CONTAMINATION',
      original,
      details: {
        parsedPortion: '',
        remainingText: text,
        remainingMeaningful: true,
      }
    }
  }

  return { extracted: null, contaminated: false, warning: null, original }
}

export function extractParking(value: unknown): ContaminationResult<ParkingResult> {
  const original = value
  const text = String(value ?? '').trim()

  if (!text) {
    return { extracted: null, contaminated: false, warning: null, original }
  }

  const result: ParkingResult = {}
  const parsedParts: string[] = []

  // Pattern: "2 covered" or "2 c.p." or "2 cp"
  const coveredMatch = text.match(/(\d+)\s*(?:covered|c\.?p\.?|cp)\b/i)
  if (coveredMatch) {
    result.covered = Number(coveredMatch[1])
    parsedParts.push(coveredMatch[0])
  }

  // Pattern: "1 open" or "1 o.p." or "1 op"
  const openMatch = text.match(/(\d+)\s*(?:open|o\.?p\.?|op)\b/i)
  if (openMatch) {
    result.open = Number(openMatch[1])
    parsedParts.push(openMatch[0])
  }

  // Pattern: "visitor" or "visitor parking"
  const visitorMatch = text.match(/(\d+)?\s*(?:visitor|guest)\s*parking?/i)
  if (visitorMatch) {
    result.visitor = visitorMatch[1] ? Number(visitorMatch[1]) : 1
    parsedParts.push(visitorMatch[0])
  }

  // Calculate total
  if (result.covered || result.open || result.visitor) {
    result.total = (result.covered || 0) + (result.open || 0) + (result.visitor || 0)
  }

  // Check for simple number at start
  if (!result.covered && !result.open && !result.visitor) {
    const simpleMatch = text.match(/^(\d+)/)
    if (simpleMatch) {
      const count = Number(simpleMatch[1])
      result.total = count
      parsedParts.push(simpleMatch[0])
    }
  }

  if (Object.keys(result).length > 0) {
    const parsingLen = parsedParts.reduce((sum, p) => sum + p.length, 0)
    const remainingText = text
    parsedParts.forEach(p => {
      remainingText.replace(p, '')
    })
    const remainingCleaned = remainingText.trim().replace(/[.,;:\-|/\\()[\]{}]/g, ' ').trim()
    const remainingMeaningful = isMeaningfulText(remainingCleaned)

    const contaminated = remainingMeaningful
    return {
      extracted: result,
      contaminated,
      warning: contaminated ? 'PARKING_SOURCE_CONTAMINATED' : null,
      original,
      details: {
        parsedPortion: JSON.stringify(result),
        remainingText: remainingCleaned,
        remainingMeaningful,
      },
    }
  }

  // Unparseable but meaningful text
  if (isMeaningfulText(text)) {
    return {
      extracted: null,
      contaminated: true,
      warning: 'PARKING_UNPARSEABLE_CONTAMINATION',
      original,
      details: {
        parsedPortion: '',
        remainingText: text,
        remainingMeaningful: true,
      }
    }
  }

  return { extracted: null, contaminated: false, warning: null, original }
}

export function extractPossession(value: unknown): ContaminationResult<PossessionResult> {
  const original = value
  const text = String(value ?? '').trim()

  if (!text) {
    return { extracted: null, contaminated: false, warning: null, original }
  }

  for (const pattern of POSSESSION_PATTERNS) {
    const match = text.match(pattern.re)
    if (match) {
      const result: PossessionResult = { status: pattern.status }

      if (pattern.extractYear && match[1]) {
        result.targetYear = Number(match[1])
        result.targetDate = match[1]
      }
      if (pattern.extractDate && match[1]) {
        result.targetDate = match[1]
        const yearMatch = match[1].match(/\d{4}/)
        if (yearMatch) result.targetYear = Number(yearMatch[0])
      }

      const matchedPortion = match[0]
      const remainingText = getRemainingText(text, matchedPortion)
      const remainingCleaned = remainingText.trim().replace(/[.,;:\-|/\\()[\]{}]/g, ' ').trim()
      const remainingMeaningful = isMeaningfulText(remainingCleaned)

      // Only flag as contaminated if there's meaningful remaining content
      // (not just "by", "in", "on", "dec", "jan", etc.)
      const contaminated = remainingMeaningful && remainingCleaned.length > 5

      return {
        extracted: result,
        contaminated,
        warning: contaminated ? 'POSSESSION_SOURCE_CONTAMINATED' : null,
        original,
        details: {
          parsedPortion: JSON.stringify(result),
          remainingText: remainingCleaned,
          remainingMeaningful,
        },
      }
    }
  }

  // Unparseable but meaningful text
  if (isMeaningfulText(text)) {
    return {
      extracted: null,
      contaminated: true,
      warning: 'POSSESSION_UNPARSEABLE_CONTAMINATION',
      original,
      details: {
        parsedPortion: '',
        remainingText: text,
        remainingMeaningful: true,
      }
    }
  }

  return { extracted: null, contaminated: false, warning: null, original }
}

/**
 * Batch extract all contamination fields from a raw record
 */
export function extractAllContamination(raw: Record<string, unknown>) {
  return {
    floor: extractFloor(raw.floorLevel ?? raw.floor_level ?? raw.floor ?? raw.floorNo),
    parking: extractParking(raw.parking ?? raw.parkingSpaces ?? raw.parking_spaces),
    possession: extractPossession(raw.possessionStatus ?? raw.possession_status ?? raw.status),
  }
}