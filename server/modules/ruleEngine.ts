import type {
  DateComparisonSignal,
  EligibilitySignal,
  NegationSignal,
  NumericComparisonSignal,
  RuleAnalysisSignals,
  StructuredClaim,
} from '../types.ts';

interface NormalizedMeasurement {
  raw: string;
  minVal: number;
  maxVal: number;
  canonicalUnit: string;
  dimension: 'mass' | 'volume' | 'iu' | 'percent' | 'concentration' | 'pressure' | 'duration' | 'age' | 'raw';
}

const MASS_FACTORS_TO_MG: Record<string, number> = {
  ug: 0.001,
  mcg: 0.001,
  'µg': 0.001,
  mg: 1,
  g: 1000,
  kg: 1_000_000,
};

const VOLUME_FACTORS_TO_ML: Record<string, number> = {
  ml: 1,
  l: 1000,
};

const DURATION_FACTORS_TO_DAYS: Record<string, number> = {
  hour: 1 / 24,
  hours: 1 / 24,
  hr: 1 / 24,
  hrs: 1 / 24,
  day: 1,
  days: 1,
  week: 7,
  weeks: 7,
  wk: 7,
  wks: 7,
  month: 30,
  months: 30,
  year: 365,
  years: 365,
  yr: 365,
  yrs: 365,
};

function extractMeasurements(claim: StructuredClaim): NormalizedMeasurement[] {
  const combined = [
    claim.numberOrDosage && claim.unit ? `${claim.numberOrDosage} ${claim.unit}` : claim.numberOrDosage ?? '',
    claim.exactSentence,
  ]
    .filter(Boolean)
    .join(' ');

  const results: NormalizedMeasurement[] = [];
  const regex =
    /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:[.,]\d+)?))?\s*(mcg|µg|ug|mg\/dl|mmol\/l|mmhg|mg|kg|g|iu|ml|l|%|percent|hours?|hrs?|days?|weeks?|wks?|months?|years?|yrs?)\b/gi;

  let match: RegExpExecArray | null;
  const seen = new Set<string>();

  while ((match = regex.exec(combined)) !== null) {
    const raw = match[0].trim();
    if (seen.has(raw.toLowerCase())) continue;
    seen.add(raw.toLowerCase());

    const v1 = Number(match[1].replace(',', ''));
    const v2 = match[2] ? Number(match[2].replace(',', '')) : v1;
    if (Number.isNaN(v1) || Number.isNaN(v2)) continue;

    const minVal = Math.min(v1, v2);
    const maxVal = Math.max(v1, v2);
    const unitRaw = match[3].toLowerCase();

    if (unitRaw in MASS_FACTORS_TO_MG) {
      const f = MASS_FACTORS_TO_MG[unitRaw];
      results.push({
        raw,
        minVal: minVal * f,
        maxVal: maxVal * f,
        canonicalUnit: 'mg',
        dimension: 'mass',
      });
    } else if (unitRaw in VOLUME_FACTORS_TO_ML) {
      const f = VOLUME_FACTORS_TO_ML[unitRaw];
      results.push({
        raw,
        minVal: minVal * f,
        maxVal: maxVal * f,
        canonicalUnit: 'mL',
        dimension: 'volume',
      });
    } else if (unitRaw in DURATION_FACTORS_TO_DAYS) {
      const f = DURATION_FACTORS_TO_DAYS[unitRaw];
      results.push({
        raw,
        minVal: minVal * f,
        maxVal: maxVal * f,
        canonicalUnit: 'days',
        dimension: 'duration',
      });
    } else if (unitRaw === 'iu') {
      results.push({ raw, minVal, maxVal, canonicalUnit: 'IU', dimension: 'iu' });
    } else if (unitRaw === '%' || unitRaw === 'percent') {
      results.push({ raw, minVal, maxVal, canonicalUnit: '%', dimension: 'percent' });
    } else if (unitRaw === 'mmhg') {
      results.push({ raw, minVal, maxVal, canonicalUnit: 'mmHg', dimension: 'pressure' });
    } else if (unitRaw === 'mg/dl' || unitRaw === 'mmol/l') {
      results.push({ raw, minVal, maxVal, canonicalUnit: unitRaw, dimension: 'concentration' });
    }
  }

  return results;
}

function compareNumerics(claimA: StructuredClaim, claimB: StructuredClaim): NumericComparisonSignal {
  const mA = extractMeasurements(claimA).filter((m) => m.dimension !== 'duration');
  const mB = extractMeasurements(claimB).filter((m) => m.dimension !== 'duration');

  const valuesA = mA.map((m) => m.raw);
  const valuesB = mB.map((m) => m.raw);

  const mismatches: string[] = [];
  for (const a of mA) {
    for (const b of mB) {
      if (a.dimension !== b.dimension || a.canonicalUnit !== b.canonicalUnit) continue;
      // Check if ranges are disjoint
      const disjoint = a.maxVal < b.minVal || b.maxVal < a.minVal;
      if (disjoint) {
        mismatches.push(`${a.raw} (${a.minVal === a.maxVal ? a.minVal : `${a.minVal}-${a.maxVal}`} ${a.canonicalUnit}) vs ${b.raw} (${b.minVal === b.maxVal ? b.minVal : `${b.minVal}-${b.maxVal}`} ${b.canonicalUnit})`);
      }
    }
  }

  return {
    hasNumericDifference: mismatches.length > 0,
    valuesA,
    valuesB,
    detail: mismatches.length > 0 ? `Disjoint numeric quantities detected: ${mismatches.slice(0, 2).join('; ')}` : null,
  };
}

function extractYearsAndDurations(claim: StructuredClaim): { years: number[]; durations: string[] } {
  const text = `${claim.timePeriod ?? ''} ${claim.exactSentence}`;
  const yearsSet = new Set<number>();
  const yearMatches = text.match(/\b(19\d{2}|20[0-3]\d)\b/g) ?? [];
  for (const ym of yearMatches) {
    yearsSet.add(Number(ym));
  }

  const durations = extractMeasurements(claim)
    .filter((m) => m.dimension === 'duration')
    .map((m) => m.raw);

  return {
    years: [...yearsSet].sort((a, b) => a - b),
    durations,
  };
}

function compareDates(claimA: StructuredClaim, claimB: StructuredClaim): DateComparisonSignal {
  const tA = extractYearsAndDurations(claimA);
  const tB = extractYearsAndDurations(claimB);

  const details: string[] = [];
  if (tA.years.length > 0 && tB.years.length > 0) {
    const overlap = tA.years.some((y) => tB.years.includes(y));
    if (!overlap) {
      details.push(`Different reference years (${tA.years.join(', ')} vs ${tB.years.join(', ')})`);
    }
  }

  const durA = extractMeasurements(claimA).filter((m) => m.dimension === 'duration');
  const durB = extractMeasurements(claimB).filter((m) => m.dimension === 'duration');
  for (const a of durA) {
    for (const b of durB) {
      if (a.maxVal < b.minVal || b.maxVal < a.minVal) {
        details.push(`Different durations (${a.raw} vs ${b.raw})`);
      }
    }
  }

  return {
    hasTemporalDifference: details.length > 0,
    yearsA: tA.years,
    yearsB: tB.years,
    durationsA: tA.durations,
    durationsB: tB.durations,
    detail: details.length > 0 ? details.join('; ') : null,
  };
}

const NEGATION_CUES = /\b(not recommended|should not|do not|never|avoid|contraindicated|no evidence|ineffective|prohibited|discouraged|against|without benefit)\b/i;

function compareNegation(claimA: StructuredClaim, claimB: StructuredClaim): NegationSignal {
  const lexicalNegA = NEGATION_CUES.test(claimA.exactSentence);
  const lexicalNegB = NEGATION_CUES.test(claimB.exactSentence);

  const effA = claimA.negationStatus === 'negated' || lexicalNegA;
  const effB = claimB.negationStatus === 'negated' || lexicalNegB;
  const opposite = effA !== effB;

  let detail: string | null = null;
  if (opposite) {
    detail = `Polarity opposition: Claim A is ${claimA.negationStatus}${lexicalNegA ? ' (negation cue)' : ''} while Claim B is ${claimB.negationStatus}${lexicalNegB ? ' (negation cue)' : ''}.`;
  } else if (claimA.negationStatus === 'conditional' || claimB.negationStatus === 'conditional') {
    detail = `Conditional qualification present (${claimA.negationStatus} vs ${claimB.negationStatus}).`;
  }

  return {
    hasPolarityOpposition: opposite,
    statusA: claimA.negationStatus,
    statusB: claimB.negationStatus,
    detail,
  };
}

interface PopulationTag {
  label: string;
  group: string;
}

const POPULATION_PATTERNS: Array<{ pattern: RegExp; label: string; group: string }> = [
  { pattern: /\b(infants?|neonates?|newborns?)\b/i, label: 'infants/neonates', group: 'age_pediatric' },
  { pattern: /\b(children|pediatric|paediatric|adolescents?|teens?)\b/i, label: 'children/adolescents', group: 'age_pediatric' },
  { pattern: /\b(older adults?|elderly|geriatric|aged?\s*(?:6[05]|7\d|8\d)\+|over\s*(?:6[05]|7\d))\b/i, label: 'older adults', group: 'age_elderly' },
  { pattern: /\b(adults?|18\s*(?:years|yrs)?\s*(?:and\s*older|or\s*older|\+))\b/i, label: 'adults', group: 'age_adult' },
  { pattern: /\b(pregnant|pregnancy|gestational)\b/i, label: 'pregnant individuals', group: 'pregnancy' },
  { pattern: /\b(lactating|breastfeeding|nursing)\b/i, label: 'lactating individuals', group: 'lactation' },
  { pattern: /\b(renal impairment|chronic kidney|ckd|kidney disease)\b/i, label: 'renal impairment/CKD', group: 'renal' },
  { pattern: /\b(hepatic impairment|liver disease|cirrhosis)\b/i, label: 'hepatic impairment', group: 'hepatic' },
  { pattern: /\b(type\s*[12]\s*diabetes|diabetic)\b/i, label: 'diabetes', group: 'diabetes' },
  { pattern: /\b(hypertension|high blood pressure)\b/i, label: 'hypertension', group: 'cardio' },
  { pattern: /\b(immunocompromised|immunosuppressed)\b/i, label: 'immunocompromised', group: 'immune' },
];

function detectPopulationTags(claim: StructuredClaim): PopulationTag[] {
  const text = `${claim.populationOrAgeGroup ?? ''} ${claim.conditionsOrExceptions ?? ''} ${claim.exactSentence}`;
  const tags: PopulationTag[] = [];
  for (const entry of POPULATION_PATTERNS) {
    if (entry.pattern.test(text)) {
      tags.push({ label: entry.label, group: entry.group });
    }
  }
  return tags;
}

function compareEligibility(claimA: StructuredClaim, claimB: StructuredClaim): EligibilitySignal {
  const tagsA = detectPopulationTags(claimA);
  const tagsB = detectPopulationTags(claimB);

  const popA = claimA.populationOrAgeGroup ?? (tagsA.length ? tagsA.map((t) => t.label).join(', ') : null);
  const popB = claimB.populationOrAgeGroup ?? (tagsB.length ? tagsB.map((t) => t.label).join(', ') : null);

  const groupsA = new Set(tagsA.map((t) => t.group));
  const groupsB = new Set(tagsB.map((t) => t.group));

  let hasDiff = false;
  let detail: string | null = null;

  const onlyA = tagsA.filter((t) => !groupsB.has(t.group));
  const onlyB = tagsB.filter((t) => !groupsA.has(t.group));

  if (onlyA.length > 0 || onlyB.length > 0) {
    hasDiff = true;
    detail = `Different eligibility/population markers: Claim A targets [${popA ?? 'general/unspecified'}]; Claim B targets [${popB ?? 'general/unspecified'}].`;
  } else if (popA && popB && popA.toLowerCase() !== popB.toLowerCase()) {
    hasDiff = true;
    detail = `Population phrasing differs (${popA} vs ${popB}).`;
  }

  return {
    hasPopulationDifference: hasDiff,
    populationA: popA,
    populationB: popB,
    detail,
  };
}

export function evaluateDeterministicRules(
  claimA: StructuredClaim,
  claimB: StructuredClaim
): RuleAnalysisSignals {
  return {
    numeric: compareNumerics(claimA, claimB),
    date: compareDates(claimA, claimB),
    negation: compareNegation(claimA, claimB),
    eligibility: compareEligibility(claimA, claimB),
  };
}
