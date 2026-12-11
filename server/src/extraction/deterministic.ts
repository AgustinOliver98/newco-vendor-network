import type {Credential, PricingItem, ServiceCategory, VendorDraft} from '../domain/types.js';
import {emptyDraft} from '../domain/types.js';
import {RULE_VERSIONS, type RuleVersionId} from './ruleVersions.js';

/**
 * Deterministic fixture-mode extractor. It is NOT a model: it is a small, versioned
 * rule set that lets reviewers run the full workflow without API keys. Its output is
 * always labelled as simulated in the API and UI.
 */

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DATE_RE = /\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})\b/i;

export function parseLongDate(text: string): string | null {
    const m = text.match(DATE_RE);
    if (!m) return null;
    const month = MONTHS.indexOf(m[1].toLowerCase()) + 1;
    return `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

export function splitSentences(text: string): string[] {
    return text
        .split(/(?<=[.!?])\s+(?=[A-Z$])/)
        .map((s) => s.trim())
        .filter(Boolean);
}

const strip = (s: string) => s.replace(/[.;,\s]+$/, '').trim();

function categoryOf(sentence: string): ServiceCategory | null {
    if (/\b(HVAC|heating|cooling|air condition)/i.test(sentence)) return 'HVAC';
    if (/\bclean/i.test(sentence)) return 'Cleaning';
    if (/\b(landscap|garden|lawn)/i.test(sentence)) return 'Landscaping';
    return null;
}

function serviceAreas(sentence: string): string[] | null {
    const serve = sentence.match(/\bserv(?:e|es|ing)\s+(.+)$/i);
    const on = sentence.match(/\b(?:on|in)\s+([A-Z][\w-]*(?:\s+[A-Z][\w-]*)+)/);
    const raw = serve?.[1] ?? on?.[1];
    if (!raw) return null;
    return strip(raw)
        .split(/,\s*|\s+and\s+/)
        .map((a) => strip(a))
        .filter((a) => /^[A-Z]/.test(a));
}

function money(s: string): number {
    return Number(s.replace(/[$,]/g, ''));
}

function pricingFromClause(clause: string, sentence: string, detectStartingAt: boolean): PricingItem | null {
    const base = {
        currency: 'USD' as const,
        minimum: null as string | null,
        conditions: [] as string[],
        effectiveDate: null as string | null,
        amountMax: null as number | null,
        source: strip(clause),
    };

    if (/\b(require[sd]?|by) (a )?(separate )?quote\b/i.test(clause) && !/\$/.test(clause)) {
        const service = strip(clause.split(/\brequire/i)[0]) || 'Quoted work';
        return {...base, service, kind: 'rate', basis: 'quote_required', qualifier: null, amount: null};
    }

    const amounts = [...clause.matchAll(/\$\s?([\d,]+(?:\.\d+)?)/g)].map((m) => money(m[1]));
    if (amounts.length === 0) return null;

    const basis: PricingItem['basis'] = /\b(per hour|hourly|\/\s?hr)\b/i.test(clause)
        ? 'hourly'
        : /\bper (visit|clean|service|callout)\b/i.test(clause)
            ? 'per_visit'
            : 'flat';
    const isFee = /\b(callout|call-out|trip charge|fee)\b/i.test(clause);
    const isRange = /\$\s?[\d,]+\s?[-–]\s?\$?\s?[\d,]+/.test(clause);

    let qualifier: PricingItem['qualifier'] = 'fixed';
    if (isRange) qualifier = 'estimate_range';
    else if (detectStartingAt && /\b(starts? at|starting at|from|as low as)\s+\$/i.test(clause)) qualifier = 'starting_at';

    const before = strip(clause.split(/\$|\bstarts? at\b|\bstarting at\b|\bestimated\b/i)[0].replace(/^(plus|and)\s+/i, ''));
    const service = isFee ? 'Callout fee' : before || 'Service';

    const minimum = sentence.match(/\bminimum (?!stated)([^,.;]+)/i)?.[1]?.trim() ?? null;
    const conditions = sentence
        .split(/[,;]\s*/)
        .slice(1)
        .map(strip)
        .filter((c) => c && !/\bminimum\b/i.test(c) && !/\$/.test(c) && !/^plus\b/i.test(c));

    return {
        ...base,
        service,
        kind: isFee ? 'fee' : 'rate',
        basis,
        qualifier,
        amount: amounts[0],
        amountMax: isRange ? (amounts[1] ?? null) : null,
        minimum: isFee ? null : minimum,
        conditions: isFee ? [] : conditions,
    };
}

function credentialFrom(sentence: string): Credential | null {
    const kind: Credential['kind'] | null = /\blicen[cs]e/i.test(sentence)
        ? 'license'
        : /\b(insurance|COI)\b/i.test(sentence)
            ? 'insurance'
            : null;
    if (!kind) return null;
    const reference = sentence.match(/\b([A-Z][A-Z0-9]*(?:-[A-Z0-9]+){1,})\b/)?.[1] ?? null;
    const expiresOn = /expir/i.test(sentence) ? parseLongDate(sentence) : null;
    if (!reference && !expiresOn) return null; // a bare claim is not evidence
    return {kind, reference, expiresOn, source: strip(sentence), reviewStatus: 'unreviewed'};
}

export function extractDeterministic(text: string, version: RuleVersionId): VendorDraft {
    const rules = RULE_VERSIONS[version];
    const draft = emptyDraft();
    const sentences = splitSentences(text);

    if (sentences[0] && !/\b(contact|\$)/i.test(sentences[0])) {
        draft.companyName = {value: strip(sentences[0]), source: strip(sentences[0])};
    }

    const contactSentence = sentences.find((s) => /^contact\b/i.test(s) || /@/.test(s));
    if (contactSentence) {
        const name = contactSentence.match(/^contact\s+([^,]+)/i)?.[1];
        const email = contactSentence.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];
        const phone = contactSentence.match(/\b\d{3}-\d{3}-\d{4}\b/)?.[0];
        if (name) draft.contactName = {value: strip(name), source: strip(name)};
        if (email) draft.contactEmail = {value: email, source: email};
        if (phone) draft.contactPhone = {value: phone, source: phone};
    }

    const categorySentence = sentences.find((s) => s !== contactSentence && s !== sentences[0] && categoryOf(s) && !/\$/.test(s));
    if (categorySentence) {
        draft.serviceCategory = {value: categoryOf(categorySentence), source: strip(categorySentence)};
        draft.serviceDescription = {value: strip(categorySentence), source: strip(categorySentence)};
    }

    const areaSentence = sentences.find((s) => serviceAreas(s));
    if (areaSentence) draft.serviceAreas = {value: serviceAreas(areaSentence), source: strip(areaSentence)};

    const availability = sentences.find((s) =>
        /\b((mon|tues|wednes|thurs|fri|satur|sun)days?|weekdays?|weekends?|availability|available)\b|\d(am|pm)/i.test(s) &&
        !/\$|quote/i.test(s),
    );
    if (availability) draft.availability = {value: strip(availability), source: strip(availability)};

    const effective = sentences.find((s) => /\brates? effective\b/i.test(s));
    const effectiveDate = effective ? parseLongDate(effective) : null;

    for (const s of sentences) {
        if (!/\$|\bquote\b/i.test(s)) continue;
        const clauses = s.split(/,?\s+plus\s+/i);
        for (const clause of clauses) {
            const item = pricingFromClause(clause, clause === clauses[0] ? s : clause, rules.detectStartingAt);
            if (item) {
                item.effectiveDate = effectiveDate;
                if (effectiveDate && effective) item.conditions.push(`Rates effective ${effectiveDate}`);
                draft.pricing.push(item);
            }
        }
    }

    for (const s of sentences) {
        const cred = credentialFrom(s);
        if (cred) draft.credentials.push(cred);
    }

    return draft;
}
