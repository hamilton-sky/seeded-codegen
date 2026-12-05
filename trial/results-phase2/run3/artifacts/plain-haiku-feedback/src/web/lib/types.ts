export type Channel = "email" | "app" | "phone" | "store";
export type Area = "billing" | "delivery" | "product" | "support" | "website";
export type Status = "new" | "triaged" | "closed";
export type Sentiment = "detractor" | "passive" | "promoter";

export const CHANNELS: Channel[] = ["email", "app", "phone", "store"];
export const AREAS: Area[] = ["billing", "delivery", "product", "support", "website"];
export const STATUSES: Status[] = ["new", "triaged", "closed"];
export const SENTIMENTS: Sentiment[] = ["detractor", "passive", "promoter"];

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

export interface Topic {
  id: string;
  name: string;
  feedbackCount: number;
  averageScore: number | null;
}
