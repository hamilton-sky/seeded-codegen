// The Icon of the contract for the kits that draw Lucide's glyphs themselves (shadcn, MUI, and the shared navigation):
// the glyph from the app's generated icons.ts, at the contract's sizes, decorative unless it has a label.
// panel-frame-ui's own Icon wraps the same glyphs with its classes. Lucide is ISC licensed (THIRD_PARTY_NOTICES.md).
import type { IconProps } from "./contract.ts";
import { ICONS } from "./icons.ts";

export const ICON_PX = { sm: 14, md: 16, lg: 20, xl: 32 } as const;

/** The glyph for a name, or undefined when icons.ts does not hold it (then nothing is drawn). */
export const glyphOf = (name: string | undefined) => (name === undefined ? undefined : ICONS[name]);

export function Icon({ name, size = "md", label }: IconProps) {
  const Glyph = glyphOf(name);
  if (Glyph === undefined) return null;
  const named = label !== undefined && label !== "";
  const px = ICON_PX[size];
  return (
    <Glyph
      aria-hidden={named ? undefined : true}
      aria-label={named ? label : undefined}
      className="ui-icon"
      focusable="false"
      height={px}
      role={named ? "img" : undefined}
      strokeWidth={2}
      style={{ flex: "none" }}
      width={px}
    />
  );
}
