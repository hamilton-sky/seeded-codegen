import type { ProposalStatus } from './proposals.ts';

export interface Organisation {
  id: string;
  name: string;
  website: string | null;
  proposalCount: number;
}

export interface Reviewer {
  id: string;
  userName: string;
  fullName: string;
  organisationId: string;
}

export interface Proposal {
  id: string;
  organisationId: string;
  title: string;
  summary: string;
  amountRequested: number;
  status: ProposalStatus;
  applicantId: string;
  reviewCount: number;
  averageScore: number | null;
}

export interface Review {
  id: string;
  proposalId: string;
  score: number;
  comments: string | null;
  reviewerId: string;
}
