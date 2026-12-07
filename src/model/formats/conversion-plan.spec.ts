import { ChecklistFile, ChecklistGroup_Category, ChecklistItem_Type } from '../../../gen/ts/checklist';
import { buildConversionPlan } from './conversion-plan';

describe('buildConversionPlan', () => {
  it('files an engine-start group under Preflight and keeps the group name on the checklist', () => {
    const source = ChecklistFile.create({
      metadata: { name: 'C172' },
      groups: [
        {
          title: 'Engine Start',
          category: ChecklistGroup_Category.normal,
          checklists: [
            {
              title: 'Before Start',
              items: [{ type: ChecklistItem_Type.ITEM_CHALLENGE, prompt: 'Battery', expectation: '' }],
            },
          ],
        },
      ],
    });

    const plan = buildConversionPlan(source, 'to-garmin-pilot');

    expect(plan.file.groups).toEqual([
      expect.objectContaining({
        title: 'Preflight',
        category: ChecklistGroup_Category.normal,
        checklists: [expect.objectContaining({ title: 'Engine Start — Before Start' })],
      }),
    ]);
    expect(plan.notes.map((note) => note.text)).toContain(
      '“Engine Start” is filed under Preflight. Checklist names keep the original group.',
    );
    expect(source.groups[0].title).toBe('Engine Start');
  });

  it('leaves an exact Preflight group title unchanged', () => {
    const source = ChecklistFile.create({
      metadata: { name: 'C172' },
      groups: [
        {
          title: 'Preflight',
          category: ChecklistGroup_Category.normal,
          checklists: [{ title: 'Before Start', items: [{ type: ChecklistItem_Type.ITEM_CHALLENGE, prompt: 'Fuel' }] }],
        },
      ],
    });

    const plan = buildConversionPlan(source, 'to-garmin-pilot');

    expect(plan.file.groups[0].checklists[0].title).toBe('Before Start');
    expect(plan.notes.some((note) => note.text.includes('Preflight'))).toBe(false);
  });

  it('files an unmatched normal group under Other', () => {
    const source = ChecklistFile.create({
      metadata: { name: 'C172' },
      groups: [
        {
          title: 'Custom flows',
          category: ChecklistGroup_Category.normal,
          checklists: [{ title: 'Owner items', items: [{ type: ChecklistItem_Type.ITEM_PLAINTEXT, prompt: 'Note' }] }],
        },
      ],
    });

    const plan = buildConversionPlan(source, 'to-garmin-pilot');

    expect(plan.file.groups[0].title).toBe('Other');
    expect(plan.notes).toContainEqual({
      tone: 'watch',
      text: '“Custom flows” does not match a Garmin Pilot category, so it is filed under Other.',
    });
  });

  it('merges emergency-titled groups into Emergency', () => {
    const source = ChecklistFile.create({
      metadata: { name: 'C172' },
      groups: [
        {
          title: 'Engine Fire',
          category: ChecklistGroup_Category.normal,
          checklists: [{ title: 'On ground', items: [{ type: ChecklistItem_Type.ITEM_CHALLENGE, prompt: 'Mixture' }] }],
        },
        {
          title: 'Ditching',
          category: ChecklistGroup_Category.emergency,
          checklists: [{ title: 'Water', items: [{ type: ChecklistItem_Type.ITEM_CHALLENGE, prompt: 'Doors' }] }],
        },
      ],
    });

    const plan = buildConversionPlan(source, 'to-garmin-pilot');

    expect(plan.file.groups).toHaveLength(1);
    expect(plan.file.groups[0].title).toBe('Emergency');
    expect(plan.file.groups[0].checklists.map((checklist) => checklist.title)).toEqual([
      'Engine Fire — On ground',
      'Ditching — Water',
    ]);
  });

  it('marks NOTE prefixes and keeps ForeFlight wording', () => {
    const source = ChecklistFile.create({
      metadata: { name: 'C172', copyrightInfo: 'Pilot' },
      groups: [
        {
          title: 'Preflight',
          category: ChecklistGroup_Category.normal,
          checklists: [
            {
              title: 'Before Start',
              items: [
                { type: ChecklistItem_Type.ITEM_PLAINTEXT, prompt: 'WARNING: Door open', expectation: '' },
                {
                  type: ChecklistItem_Type.ITEM_CHALLENGE_RESPONSE,
                  prompt: 'Altimeter',
                  expectation: '%LOCAL_ALTIMETER%',
                },
                { type: ChecklistItem_Type.ITEM_PLAINTEXT, prompt: 'Centered title', centered: true },
              ],
            },
          ],
        },
      ],
    });

    const plan = buildConversionPlan(source, 'to-foreflight');
    const items = plan.file.groups[0].checklists[0].items;

    expect(items[0]).toEqual(expect.objectContaining({ type: ChecklistItem_Type.ITEM_WARNING, prompt: 'Door open' }));
    expect(items[1].expectation).toBe('%LOCAL_ALTIMETER%');
    expect(plan.notes.map((note) => note.text)).toEqual(
      expect.arrayContaining([
        'Lines that already started with NOTE, CAUTION, or WARNING were marked as that item type.',
        'Notes, cautions, warnings, and titles become ForeFlight detail items. The wording is unchanged.',
        'Garmin live-data tokens stay as text in ForeFlight: %LOCAL_ALTIMETER%.',
        'Indent and centering are dropped. These formats have no place for them.',
        'Manufacturer and copyright lines are not copied.',
      ]),
    );
  });

  it('keeps a Garmin live-data response as a live field when exporting to Garmin Pilot', () => {
    const source = ChecklistFile.create({
      metadata: { name: 'C172' },
      groups: [
        {
          title: 'Preflight',
          category: ChecklistGroup_Category.normal,
          checklists: [
            {
              title: 'Before Start',
              items: [
                {
                  type: ChecklistItem_Type.ITEM_CHALLENGE_RESPONSE,
                  prompt: 'Altimeter',
                  expectation: '%LOCAL_ALTIMETER%',
                },
              ],
            },
          ],
        },
      ],
    });

    const plan = buildConversionPlan(source, 'to-garmin-pilot');

    expect(plan.notes.some((note) => note.text.includes('%LOCAL_ALTIMETER%'))).toBe(false);
    expect(plan.stats).toEqual({ groups: 1, checklists: 1, items: 1 });
  });
});
