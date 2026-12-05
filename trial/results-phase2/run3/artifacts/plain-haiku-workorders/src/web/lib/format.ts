import { PRIORITIES, type Move, type Status } from '../../shared/types.ts';

export const PRIORITY_LABELS: readonly string[] = PRIORITIES;

export const STATUS_LABEL: Record<Status, string> = {
  reported: 'Reported',
  assigned: 'Assigned',
  'in-progress': 'In progress',
  'on-hold': 'On hold',
  done: 'Done',
  cancelled: 'Cancelled',
};

export const MOVE_LABEL: Record<Move, string> = {
  take: 'Take',
  release: 'Release',
  start: 'Start',
  hold: 'Hold',
  resume: 'Resume',
  finish: 'Finish',
  cancel: 'Cancel',
};

// The moves a card may make, by the status it is in (the board shows only these).
export const MOVES_FOR_STATUS: Record<Status, Move[]> = {
  reported: ['take', 'cancel'],
  assigned: ['start', 'release', 'cancel'],
  'in-progress': ['hold', 'finish', 'cancel'],
  'on-hold': ['resume', 'cancel'],
  done: [],
  cancelled: [],
};

const LABEL_OVERRIDES: Record<string, string> = {
  locationId: 'Location',
  assigneeId: 'Assignee id',
};

// A field's label: its name split into words, capitalised. Reference fields use the referred resource's name.
export function labelOf(field: string): string {
  if (LABEL_OVERRIDES[field]) return LABEL_OVERRIDES[field];
  const words = field.replace(/-/g, ' ').replace(/(?!^)([A-Z])/g, ' $1').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
