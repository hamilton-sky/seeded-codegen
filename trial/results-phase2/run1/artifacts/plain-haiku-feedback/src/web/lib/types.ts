export const CHANNELS = ["email", "app", "phone", "store"] as const;
export const AREAS = ["billing", "delivery", "product", "support", "website"] as const;
export const STATUSES = ["new", "triaged", "closed"] as const;

export type Channel = (typeof CHANNELS)[number];
export type Area = (typeof AREAS)[number];
export type Status = (typeof STATUSES)[number];
export type Sentiment = "detractor" | "passive" | "promoter";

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

export interface FeedbackPage {
  items: Feedback[];
  total: number;
}

export interface HomeData {
  total: number;
  states: Record<Status, number>;
  topics: Topic[];
  latest: Feedback[];
}
