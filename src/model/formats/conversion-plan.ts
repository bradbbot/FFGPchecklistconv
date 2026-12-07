import {
  Checklist,
  ChecklistFile,
  ChecklistGroup,
  ChecklistGroup_Category,
  ChecklistItem,
  ChecklistItem_Type,
} from '../../../gen/ts/checklist';
import { FormatUtils } from './format-utils';
import { GarminPilotLiveData } from './garmin-pilot-live-data';

export type ConversionDirection = 'to-foreflight' | 'to-garmin-pilot';

export interface ConversionNote {
  tone: 'change' | 'watch';
  text: string;
}

export interface ConversionStats {
  groups: number;
  checklists: number;
  items: number;
}

export interface ConversionPlan {
  file: ChecklistFile;
  notes: ConversionNote[];
  stats: ConversionStats;
}

const PREFLIGHT = [
  'preflight',
  'before start',
  'engine start',
  'starting engine',
  'before taxi',
  'taxi',
  'runup',
  'run up',
  'before takeoff',
  'before take off',
  'cockpit',
];
const TAKEOFF_CRUISE = ['takeoff cruise', 'takeoff', 'take off', 'climb', 'cruise', 'enroute', 'en route', 'departure'];
const LANDING = ['descent', 'approach', 'landing', 'after landing', 'shutdown', 'securing', 'parking'];
const EMERGENCY = ['emergency', 'engine fire', 'fire', 'ditch', 'ditching', 'evacuate', 'evacuation'];
const ABNORMAL = ['abnormal', 'precautionary', 'malfunction'];

const TOKEN_PATTERN = /%[A-Z][A-Z0-9_]*%/g;

interface Placement {
  title: string;
  category: ChecklistGroup_Category;
  confident: boolean;
}

export function buildConversionPlan(source: ChecklistFile, direction: ConversionDirection): ConversionPlan {
  const notes: ConversionNote[] = [];
  let file = reclassifyPrefixedItems(ChecklistFile.clone(source), notes);

  if (direction === 'to-garmin-pilot') {
    file = remapGroupsForGarmin(file, notes);
  } else {
    noteForeFlightItemShape(file, notes);
  }

  noteTokens(file, direction, notes);
  noteDroppedDetails(file, notes);

  if (notes.length === 0) {
    notes.push({ tone: 'change', text: 'Groups already match the other format. Item wording is unchanged.' });
  }

  return { file, notes, stats: countStats(file) };
}

function reclassifyPrefixedItems(file: ChecklistFile, notes: ConversionNote[]): ChecklistFile {
  let reclassified = 0;

  for (const group of file.groups) {
    for (const checklist of group.checklists) {
      const items: ChecklistItem[] = [];
      for (const item of checklist.items) {
        if (item.type !== ChecklistItem_Type.ITEM_PLAINTEXT && item.type !== ChecklistItem_Type.ITEM_UNKNOWN) {
          items.push(item);
          continue;
        }
        const partial = FormatUtils.promptToPartialChecklistItem(item.prompt);
        if (partial.type === undefined || partial.type === ChecklistItem_Type.ITEM_PLAINTEXT) {
          items.push(item);
          continue;
        }
        reclassified += 1;
        items.push(
          ChecklistItem.create({
            ...item,
            type: partial.type,
            prompt: partial.prompt ?? item.prompt,
          }),
        );
      }
      checklist.items = items;
    }
  }

  if (reclassified > 0) {
    notes.push({
      tone: 'change',
      text: 'Lines that already started with NOTE, CAUTION, or WARNING were marked as that item type.',
    });
  }

  return file;
}

function remapGroupsForGarmin(file: ChecklistFile, notes: ConversionNote[]): ChecklistFile {
  const buckets = new Map<string, ChecklistGroup>();
  const order: string[] = [];

  for (const group of file.groups) {
    if (group.checklists.length === 0) {
      continue;
    }

    const placement = placeGroup(group);
    const key = `${placement.category}:${placement.title}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = ChecklistGroup.create({
        title: placement.title,
        category: placement.category,
        checklists: [],
      });
      buckets.set(key, bucket);
      order.push(key);
    }

    for (const checklist of group.checklists) {
      const copy = Checklist.clone(checklist);
      copy.title = qualifyChecklistTitle(group.title, checklist.title, placement.title);
      bucket.checklists.push(copy);
    }

    if (normalize(group.title) !== normalize(placement.title)) {
      notes.push({
        tone: placement.confident ? 'change' : 'watch',
        text: placement.confident
          ? `“${group.title}” is filed under ${placement.title}. Checklist names keep the original group.`
          : `“${group.title}” does not match a Garmin Pilot category, so it is filed under Other.`,
      });
    }
  }

  file.groups = order.flatMap((key) => {
    const bucket = buckets.get(key);
    return bucket ? [bucket] : [];
  });
  return file;
}

function placeGroup(group: ChecklistGroup): Placement {
  const title = group.title;
  if (group.category === ChecklistGroup_Category.emergency || hasPhrase(title, EMERGENCY)) {
    return { title: 'Emergency', category: ChecklistGroup_Category.emergency, confident: true };
  }
  if (group.category === ChecklistGroup_Category.abnormal || hasPhrase(title, ABNORMAL)) {
    return { title: 'Abnormal', category: ChecklistGroup_Category.abnormal, confident: true };
  }

  const canonical = canonicalNormal(title);
  if (canonical) {
    return { title: canonical, category: ChecklistGroup_Category.normal, confident: true };
  }
  if (hasPhrase(title, PREFLIGHT)) {
    return { title: 'Preflight', category: ChecklistGroup_Category.normal, confident: true };
  }
  if (hasPhrase(title, LANDING)) {
    return { title: 'Landing', category: ChecklistGroup_Category.normal, confident: true };
  }
  if (hasPhrase(title, TAKEOFF_CRUISE)) {
    return { title: 'Takeoff/Cruise', category: ChecklistGroup_Category.normal, confident: true };
  }

  return { title: 'Other', category: ChecklistGroup_Category.normal, confident: false };
}

function canonicalNormal(title: string): string | undefined {
  switch (normalize(title)) {
    case 'preflight':
      return 'Preflight';
    case 'takeoff cruise':
      return 'Takeoff/Cruise';
    case 'landing':
      return 'Landing';
    case 'other':
      return 'Other';
    default:
      return undefined;
  }
}

function qualifyChecklistTitle(originalGroup: string, checklistTitle: string, canonicalTitle: string): string {
  if (normalize(originalGroup) === normalize(canonicalTitle)) {
    return checklistTitle;
  }
  if (normalize(checklistTitle).startsWith(normalize(originalGroup))) {
    return checklistTitle;
  }
  return `${originalGroup} — ${checklistTitle}`;
}

function noteForeFlightItemShape(file: ChecklistFile, notes: ConversionNote[]): void {
  const hasDetail = file.groups.some((group) =>
    group.checklists.some((checklist) =>
      checklist.items.some((item) =>
        [
          ChecklistItem_Type.ITEM_TITLE,
          ChecklistItem_Type.ITEM_PLAINTEXT,
          ChecklistItem_Type.ITEM_NOTE,
          ChecklistItem_Type.ITEM_CAUTION,
          ChecklistItem_Type.ITEM_WARNING,
        ].includes(item.type),
      ),
    ),
  );

  if (hasDetail) {
    notes.push({
      tone: 'change',
      text: 'Notes, cautions, warnings, and titles become ForeFlight detail items. The wording is unchanged.',
    });
  }
}

function noteTokens(file: ChecklistFile, direction: ConversionDirection, notes: ConversionNote[]): void {
  const leftovers = new Set<string>();

  for (const group of file.groups) {
    for (const checklist of group.checklists) {
      for (const item of checklist.items) {
        for (const token of tokensIn(item.prompt, item.expectation)) {
          const known = GarminPilotLiveData.getGarminLiveDataTypeByExpectation(token) !== undefined;
          const expectationOnly = item.expectation === token && !item.prompt.includes(token);
          const keptAsLiveField =
            direction === 'to-garmin-pilot' &&
            known &&
            expectationOnly &&
            item.type === ChecklistItem_Type.ITEM_CHALLENGE_RESPONSE;
          if (!keptAsLiveField) {
            leftovers.add(token);
          }
        }
      }
    }
  }

  if (leftovers.size === 0) {
    return;
  }

  const listed = [...leftovers].join(', ');
  notes.push({
    tone: 'watch',
    text:
      direction === 'to-foreflight'
        ? `Garmin live-data tokens stay as text in ForeFlight: ${listed}.`
        : `These tokens stay as text: ${listed}.`,
  });
}

function noteDroppedDetails(file: ChecklistFile, notes: ConversionNote[]): void {
  const dropsLayout = file.groups.some((group) =>
    group.checklists.some((checklist) => checklist.items.some((item) => item.indent > 0 || item.centered)),
  );
  if (dropsLayout) {
    notes.push({
      tone: 'watch',
      text: 'Indent and centering are dropped. These formats have no place for them.',
    });
  }

  if (file.metadata?.manufacturerInfo || file.metadata?.copyrightInfo) {
    notes.push({ tone: 'watch', text: 'Manufacturer and copyright lines are not copied.' });
  }
}

function tokensIn(prompt: string, expectation: string): string[] {
  return [...`${prompt}\n${expectation}`.matchAll(TOKEN_PATTERN)].map((match) => match[0]);
}

function hasPhrase(title: string, phrases: readonly string[]): boolean {
  const padded = ` ${normalize(title)} `;
  return phrases.some((phrase) => padded.includes(` ${normalize(phrase)} `));
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function countStats(file: ChecklistFile): ConversionStats {
  let checklists = 0;
  let items = 0;
  for (const group of file.groups) {
    checklists += group.checklists.length;
    for (const checklist of group.checklists) {
      items += checklist.items.length;
    }
  }
  return { groups: file.groups.length, checklists, items };
}
