import { createBlockId, type Block, type EditorDocument } from '@/src/types/blocks';

export type SermonTemplateId =
  | 'sunday-morning'
  | 'bible-study'
  | 'small-group'
  | 'prayer'
  | 'conference'
  | 'blank';

export type SermonTemplate = {
  id: SermonTemplateId;
  name: string;
  description: string;
  build: () => EditorDocument;
};

function section(title: string, children: Block[] = []): Block {
  return {
    id: createBlockId(),
    type: 'section',
    title,
    collapsed: false,
    children:
      children.length > 0
        ? children
        : [{ id: createBlockId(), type: 'paragraph', text: '' }],
  };
}

function para(text = ''): Block {
  return { id: createBlockId(), type: 'paragraph', text };
}

function bullet(text = ''): Block {
  return { id: createBlockId(), type: 'bullet', text };
}

function checklist(text: string): Block {
  return { id: createBlockId(), type: 'checklist', text, checked: false };
}

function scripture(label: string): Block {
  return { id: createBlockId(), type: 'scripture', refId: createBlockId(), label };
}

export const SERMON_TEMPLATES: SermonTemplate[] = [
  {
    id: 'sunday-morning',
    name: 'Sunday Morning',
    description: 'Header, key verse, points, application, prayer',
    build: () => ({
      version: 1,
      blocks: [
        section('Header', [
          para('Speaker: '),
          para('Date: '),
          para('Series: '),
        ]),
        scripture('John 3:16'),
        section('Points', [bullet('Point 1'), bullet('Point 2'), bullet('Point 3')]),
        section('Application', [para('')]),
        section('Prayer', [para('')]),
      ],
    }),
  },
  {
    id: 'bible-study',
    name: 'Bible Study',
    description: 'Passage, observation, interpretation, application',
    build: () => ({
      version: 1,
      blocks: [
        scripture('Romans 8:1'),
        section('Observation', [bullet('')]),
        section('Interpretation', [para('')]),
        section('Application', [checklist('Act on this week')]),
      ],
    }),
  },
  {
    id: 'small-group',
    name: 'Small Group',
    description: 'Icebreaker, passage, discussion, prayer requests',
    build: () => ({
      version: 1,
      blocks: [
        section('Icebreaker', [para('')]),
        scripture('Philippians 4:6-7'),
        section('Discussion', [bullet('Question 1'), bullet('Question 2')]),
        section('Prayer requests', [checklist('')]),
      ],
    }),
  },
  {
    id: 'prayer',
    name: 'Prayer',
    description: 'Adoration, confession, thanksgiving, supplication',
    build: () => ({
      version: 1,
      blocks: [
        section('Adoration', [para('')]),
        section('Confession', [para('')]),
        section('Thanksgiving', [bullet('')]),
        section('Supplication', [checklist('')]),
      ],
    }),
  },
  {
    id: 'conference',
    name: 'Conference',
    description: 'Session notes with takeaways',
    build: () => ({
      version: 1,
      blocks: [
        section('Session', [para('Speaker: '), para('Title: ')]),
        scripture('Isaiah 40:31'),
        section('Notes', [para('')]),
        section('Takeaways', [bullet(''), bullet('')]),
      ],
    }),
  },
  {
    id: 'blank',
    name: 'Blank',
    description: 'Empty note',
    build: () => ({
      version: 1,
      blocks: [para('')],
    }),
  },
];

export function getTemplate(id: SermonTemplateId): SermonTemplate | undefined {
  return SERMON_TEMPLATES.find((t) => t.id === id);
}
