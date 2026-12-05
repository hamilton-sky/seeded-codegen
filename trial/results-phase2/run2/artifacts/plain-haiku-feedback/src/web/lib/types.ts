export const CHANNELS = ["email", "app", "phone", "store"] as const;
export type Channel = (typeof CHANNELS)[number];

export const AREAS = ["billing", "delivery", "product", "support", "website"] as const;
export type Area = (typeof AREAS)[number];

export const STATUSES = ["new", "triaged", "closed"] as const;
export type Status = (typeof STATUSES)[number];

export const SENTIMENTS = ["detractor", "passive", "promoter"] as const;
export type Sentiment = (typeof SENTIMENTS)[number];

export interface Topic {
  id: string;
  name: string;
  feedbackCount: number;
  averageScore: number | null;
}

export interface Feedback {
  id: string;
  score: number;
  comment: string;
  channel: Channel;
  areas: Area[];
  topicIds: string[];
  customerEmail: string | null;
  receivedAt: string;
  sentiment: Sentiment;
  status: Status;
}

export interface Page<T> {
  items: T[];
  total: number;
}
