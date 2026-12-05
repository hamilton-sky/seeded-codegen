/** The feedback list's filters. The URL carries them under the same names the API uses. */
export interface FilterDraft {
  q: string;
  channel: string;
  areas: string[];
  topicId: string;
  status: string;
  sentiment: string;
  scoreMin: string;
  scoreMax: string;
  receivedFrom: string;
  receivedTo: string;
}

export const EMPTY_FILTERS: FilterDraft = {
  q: "",
  channel: "",
  areas: [],
  topicId: "",
  status: "",
  sentiment: "",
  scoreMin: "",
  scoreMax: "",
  receivedFrom: "",
  receivedTo: "",
};

export function draftFromParams(params: URLSearchParams): FilterDraft {
  return {
    q: params.get("q") ?? "",
    channel: params.get("channel") ?? "",
    areas: params.getAll("areas"),
    topicId: params.get("topicIds") ?? "",
    status: params.get("status") ?? "",
    sentiment: params.get("sentiment") ?? "",
    scoreMin: params.get("score.gte") ?? "",
    scoreMax: params.get("score.lte") ?? "",
    receivedFrom: params.get("receivedAt.gte") ?? "",
    receivedTo: params.get("receivedAt.lt") ?? "",
  };
}

export function paramsFromDraft(draft: FilterDraft): URLSearchParams {
  const params = new URLSearchParams();
  const set = (key: string, value: string): void => {
    const trimmed = value.trim();
    if (trimmed) params.set(key, trimmed);
  };
  set("q", draft.q);
  set("channel", draft.channel);
  for (const area of draft.areas) params.append("areas", area);
  set("topicIds", draft.topicId);
  set("status", draft.status);
  set("sentiment", draft.sentiment);
  set("score.gte", draft.scoreMin);
  set("score.lte", draft.scoreMax);
  set("receivedAt.gte", draft.receivedFrom);
  set("receivedAt.lt", draft.receivedTo);
  return params;
}
