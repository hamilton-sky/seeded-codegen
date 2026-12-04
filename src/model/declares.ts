// Whether a resource has a custom file. Apart from api-model.ts so the field kinds can use it without an import cycle.
import type { ModelResource } from "./api-model";

/** Whether the resource declares any hook, action or transition effect (and so has a custom file its router imports). */
export const declaresCustom = (r: ModelResource): boolean =>
  (r.hooks?.length ?? 0) > 0 || (r.actions?.length ?? 0) > 0 || (r.sm?.transitions.some((t) => t.effect) ?? false);
