import type { z } from "zod";
import { Link as MuiLink } from "@mui/material";
import { organisationCreate, organisationUpdate } from "../shared/organisations.ts";
import { reviewerCreate, reviewerUpdate } from "../shared/reviewers.ts";
import { proposalCreate, proposalUpdate } from "../shared/proposals.ts";
import { reviewCreate, reviewUpdate } from "../shared/reviews.ts";
import { formatValue } from "./lib";
import { Markdown } from "./markdown";
import { StatusChip } from "./ui";
import type { Column } from "./ui";

export type FormField = {
  field: string;
  label: string;
  kind: "text" | "textarea" | "number" | "ref";
  ref?: string;
  optional?: boolean;
  fixedOnEdit?: boolean;
};

export type Resource = {
  path: string;
  title: string;
  singular: string;
  intro: string;
  refs: string[];
  columns: Column[];
  detail: Column[];
  form: FormField[];
  create: z.ZodType;
  update: z.ZodType;
  actions?: { action: string; label: string }[];
};

const organisationsRes: Resource = {
  path: "organisations",
  title: "Organisations",
  singular: "organisation",
  intro: "Community groups that apply for grants, and the organisations reviewers belong to.",
  refs: [],
  columns: [
    { field: "name", label: "Name" },
    {
      field: "website",
      label: "Website",
      render: (r) =>
        typeof r.website === "string" && r.website ? (
          <MuiLink href={r.website} target="_blank" rel="noopener noreferrer">
            {r.website}
          </MuiLink>
        ) : (
          ""
        ),
    },
    { field: "proposalCount", label: "Proposal count" },
  ],
  detail: [],
  form: [
    { field: "name", label: "Name", kind: "text" },
    { field: "website", label: "Website", kind: "text", optional: true },
  ],
  create: organisationCreate,
  update: organisationUpdate,
};
organisationsRes.detail = organisationsRes.columns;

const reviewersRes: Resource = {
  path: "reviewers",
  title: "Reviewers",
  singular: "reviewer",
  intro: "The panel chair's list of people from the sector who score applications.",
  refs: ["organisations"],
  columns: [
    { field: "userName", label: "User name" },
    { field: "fullName", label: "Full name" },
    { field: "organisationId", label: "Organisation", render: (r, l) => l("organisations", r.organisationId) },
  ],
  detail: [],
  form: [
    { field: "userName", label: "User name", kind: "text" },
    { field: "fullName", label: "Full name", kind: "text" },
    { field: "organisationId", label: "Organisation", kind: "ref", ref: "organisations" },
  ],
  create: reviewerCreate,
  update: reviewerUpdate,
};
reviewersRes.detail = reviewersRes.columns;

const proposalColumns: Column[] = [
  { field: "title", label: "Title" },
  { field: "organisationId", label: "Organisation", render: (r, l) => l("organisations", r.organisationId) },
  { field: "amountRequested", label: "Amount requested" },
  { field: "status", label: "Status", render: (r) => <StatusChip status={formatValue(r.status)} /> },
  { field: "applicantId", label: "Applicant id" },
  { field: "reviewCount", label: "Review count" },
  { field: "averageScore", label: "Average score" },
];

const proposalsRes: Resource = {
  path: "proposals",
  title: "Applications",
  singular: "application",
  intro: "Grant applications from community groups, from draft to decision.",
  refs: ["organisations"],
  columns: proposalColumns,
  detail: [
    proposalColumns[1],
    proposalColumns[0],
    { field: "summary", label: "Summary", render: (r) => <Markdown source={formatValue(r.summary)} /> },
    ...proposalColumns.slice(2),
  ],
  form: [
    { field: "organisationId", label: "Organisation", kind: "ref", ref: "organisations" },
    { field: "title", label: "Title", kind: "text" },
    { field: "summary", label: "Summary", kind: "textarea" },
    { field: "amountRequested", label: "Amount requested", kind: "number" },
  ],
  create: proposalCreate,
  update: proposalUpdate,
  actions: [
    { action: "submit", label: "Submit" },
    { action: "review", label: "Review" },
    { action: "fund", label: "Fund" },
    { action: "decline", label: "Decline" },
    { action: "withdraw", label: "Withdraw" },
  ],
};

const reviewsRes: Resource = {
  path: "reviews",
  title: "Reviews",
  singular: "review",
  intro: "Scores from 1 to 10 that reviewers give applications under review.",
  refs: ["proposals"],
  columns: [
    { field: "id", label: "Id" },
    { field: "proposalId", label: "Proposal", render: (r, l) => l("proposals", r.proposalId) },
    { field: "score", label: "Score" },
    { field: "comments", label: "Comments" },
    { field: "reviewerId", label: "Reviewer id" },
  ],
  detail: [],
  form: [
    { field: "proposalId", label: "Proposal", kind: "ref", ref: "proposals", fixedOnEdit: true },
    { field: "score", label: "Score", kind: "number" },
    { field: "comments", label: "Comments", kind: "text", optional: true },
  ],
  create: reviewCreate,
  update: reviewUpdate,
};
reviewsRes.detail = reviewsRes.columns.slice(1);

export const resources: Record<string, Resource> = {
  proposals: proposalsRes,
  organisations: organisationsRes,
  reviewers: reviewersRes,
  reviews: reviewsRes,
};

export const navOrder = ["proposals", "organisations", "reviewers", "reviews"];
