// The UI component contract: every component the web runtime renders, with the props it passes. A UI kit (an
// adapter in web-ui/<kit>/) implements all of it in src/web/ui/index.tsx and ends with
// `export const kit = { ... } satisfies UiKit`, so a kit that misses a component or a prop fails `npm run typecheck`.
// Copied as is into every --ui app (src/web/ui/contract.ts).
//
// The props are only half of the contract. The other half is the DOM the app's stepper site and its screenshots
// read, the same in every kit (test/ui-components.test.ts checks it for the app's kit):
//
// - Fields: `id` and `data-testid` sit on the native control (<input>, <textarea>, <select>, a checkbox <input>),
//   the control is labelled by `label`, and an `error` shows at `#<id>-error` with aria-invalid and
//   aria-describedby on the control. SelectField is a native <select>; Checkbox is a native checkbox.
// - Table: a native <table> with a <caption>, <thead> <th> per column and a <tbody> <tr> per row in `rows` order
//   (the runtime puts each row's data-testid on those <tr>s). `data-testid` is on the table or an element around it.
// - Pagination: a <nav> named by `label`; the status ("Page <n>") carries data-pagination-status; Previous, then
//   Next, which is the last <button> inside it.
// - FilterBar and Form are <form>s, with their actions inside; FilterBar is named by `label` (on the form or a landmark around
//   it). Form shows `error`
//   with role="alert".
// - ConfirmDialog: while open, its buttons (Cancel, then `confirmLabel`) are visible inside an open <dialog> or a
//   [role="alertdialog"]; the confirm button carries `confirmTestId`.
// - DescriptionList: a <dl> of <dt>/<dd> pairs in order, `data-testid` on the <dl>.
// - PageHeader: the title in an <h1>. EmptyState: the title in an <h2>. Alert: role="alert" for `error`, with its
//   `data-testid` on the element holding the text. Skeleton: aria-hidden.
// - Shell: the navigation is data (`nav.items`) and the kit draws it. Exactly one <nav aria-label="Main"> holds one link
//   per item (href, `data-testid` from `testId`, aria-current="page" on the current one, the item's label as its
//   accessible name in every state), inside a side panel that has a collapse toggle (data-testid="nav-collapse-toggle",
//   aria-expanded, aria-controls). Collapsed, the panel is a rail of icons or initials: the labels stay in the DOM
//   (visually hidden, never display:none), a tooltip shows on hover and focus, and the choice is kept in localStorage
//   "codegen-nav-collapsed". Below 768px (one breakpoint, every kit) the panel is a modal drawer opened by a menu
//   button (data-testid="nav-menu-button", aria-expanded, aria-controls) in a top bar: Escape closes it, Tab stays
//   inside, focus returns to the button. The page is in a <main>. See web-ui/shared/shell-state.ts. With layout
//   "topbar" the same <nav aria-label="Main"> sits in one bar across the top (brand, links, toolbar) from 768px up, has no
//   collapse toggle, and is the same drawer below that; the links wrap rather than overflow.
// - Breadcrumbs: a <nav aria-label="Breadcrumb"> holding an <ol> of items; every item but the last is a link (when it has
//   an href) and the last carries aria-current="page".
// - Sheet: while open, a modal <dialog open> (or [role="dialog"]) named by its title (an <h2>), over the page, on the
//   inline-end edge from 768px and full screen below; Escape and the close button (data-testid="sheet-close") call
//   onOpenChange(false); focus moves in and returns to what opened it. `footer` is the sheet's action row.
// - Tabs: a role="tablist" named by `label` of role="tab" buttons (aria-selected, aria-controls, roving tabindex; Left and
//   Right move and select, Home and End jump) and one role="tabpanel" per tab, labelled by its tab, the inactive ones
//   `hidden`. A tab's data-testid is its `testId`; its count shows after the label.
// - Board: a <div> of <section aria-label="<column label>"> per column with its count, a tone dot and its cards as
//   <article>s (BoardCard); the columns scroll sideways in a row, each 85vw wide on a phone. A column with no cards says so.
// - StatGrid and StatCard: a grid of cards; a StatCard shows `label`, a big `value` and, with `href`, is a link around them;
//   `children` (state badges) follow.
// - Toaster: a region with role="status" and aria-live="polite" holding one element per toast (data-testid="toast", its
//   message as text and a dismiss button, data-testid="toast-dismiss"). Errors are never toasts: they stay Alerts.
// - Icon: an <svg> drawn from Lucide (ISC). Without a `label` it is decoration (aria-hidden="true", no role, no text), so a
//   Button, EmptyState or nav link that has one keeps the same accessible name, text and data-testid as without it.
//   With a `label` it is role="img" named by it. A name the app's icons.ts does not hold draws nothing.
// - ModeControl: a control labelled "Theme" inside data-testid="theme", offering System, Light and Dark. The choice
//   is kept in localStorage "panel-frame-theme" and applied as <html data-theme="light|dark|system"> before paint.
import type { AnchorHTMLAttributes, ChangeEvent, ComponentType, CSSProperties, FormEvent, Key, ReactNode } from "react";

/** A data-testid, as a prop. */
export type TestId = { "data-testid"?: string };

export type MotionLevel = "none" | "subtle" | "full";
export type ColorMode = "system" | "light" | "dark";

/** Colors for one mode. Every text color keeps 4.5:1 against the surfaces it sits on. */
export type ThemeColors = {
  background: string;
  surface: string;
  raised: string;
  text: string;
  muted: string;
  border: string;
  accent: string;
  onAccent: string;
  danger: string;
  dangerSurface: string;
  success: string;
  successSurface: string;
  warning: string;
  warningSurface: string;
};

/** A theme: colors per mode, corner radii, spacing density and a font, the same tokens for every kit. */
export type Theme = {
  id: string;
  label: string;
  /** The mode shown until a person picks one with the ModeControl. */
  mode: ColorMode;
  light: ThemeColors;
  dark: ThemeColors;
  /** Corner radii in px: small (buttons, fields), medium (cards, tables), large (dialogs). */
  radius: { sm: number; md: number; lg: number };
  /** Multiplies every padding and gap: below 1 is denser, above 1 roomier. */
  density: number;
  /** A CSS font-family list. */
  font: string;
};

export type UiProviderProps = { children: ReactNode };

/**
 * A Lucide icon's kebab-case name ("calendar", "shopping-cart"). The generator writes src/web/ui/icons.ts with exactly
 * the names the app uses; the spec's names are checked against the pinned Lucide release.
 */
export type IconName = string;

/** sm 14px, md 16px (default, beside 13-14px text), lg 20px, xl 32px. */
export type IconProps = { name: IconName; size?: "sm" | "md" | "lg" | "xl"; label?: string };

/** One navigation link. */
export type NavItem = {
  href: string;
  label: string;
  /** Beside the label, and alone in the collapsed rail, instead of the label's initials. */
  icon?: IconName;
  current: boolean;
  /** The link's data-testid. */
  testId?: string;
};

/** The props of the router's link: where it goes, and the anchor attributes the kit sets. */
export type NavLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: string };

/** Where the navigation sits: the side panel, or one bar across the top. */
export type ShellLayout = "sidebar" | "topbar";

export type ShellProps = {
  brand: string;
  /** The navigation, as data: the kit draws the landmark, the links, the rail and the phone drawer. */
  nav: { items: NavItem[] };
  layout: ShellLayout;
  /** The link a nav item renders as (the runtime's, which navigates without reloading); a plain <a href> when left out. */
  LinkComponent?: ComponentType<NavLinkProps>;
  toolbar: ReactNode;
  children: ReactNode;
};

export type PageTransitionProps = { transitionKey: string; children: ReactNode };

export type ButtonProps = TestId & {
  /** Names the button when its text is not enough (a card's "Move to Approved" says which card). */
  "aria-label"?: string;
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: "primary" | "secondary" | "danger";
  disabled?: boolean;
  /** A decorative icon before the text. */
  icon?: IconName;
};

export type PageHeaderProps = { title: string; actions?: ReactNode };

export type TableColumn<Row> = { key: string; header: ReactNode; cell: (row: Row) => ReactNode; align?: "start" | "end" };

export type TableProps<Row> = TestId & {
  columns: TableColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => Key;
  /** The table's accessible name; shown unless `hideCaption`. */
  caption: string;
  hideCaption?: boolean;
  /** Shown in one full-width row when `rows` is empty. */
  empty?: ReactNode;
};

/** `info` is for a state that is neither good nor bad news (new, draft, planned). */
export type BadgeProps = TestId & { tone: "success" | "neutral" | "warning" | "danger" | "info"; children: ReactNode };
export type SkeletonProps = { style?: CSSProperties };
/** `icon`: a decorative icon above the title. */
export type EmptyStateProps = { title: string; description?: ReactNode; action?: ReactNode; icon?: IconName };
export type AlertProps = TestId & { tone: "error" | "info" | "success" | "warning"; children: ReactNode };

export type FilterBarProps = {
  label: string;
  /** The bar holds a search box: the form is a search landmark (role="search"). */
  search?: boolean;
  actions: ReactNode;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
};

export type PaginationProps = { page: number; hasNext: boolean; label: string; onPageChange: (page: number) => void };

export type FormProps = {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  noValidate?: boolean;
  busy?: boolean;
  error?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
};

/** A row of controls with its actions beside them (a counter's amount and button). */
export type InlineFormProps = { children: ReactNode; actions: ReactNode };

type FieldProps = TestId & { id: string; label: string; error?: string; "aria-label"?: string };

export type TextFieldProps = FieldProps & {
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  type?: "text" | "email" | "date" | "number" | "datetime-local" | "url" | "tel" | "search" | "password";
  /** The browser's autofill hint, e.g. "email", "current-password", "new-password". */
  autoComplete?: string;
  inputMode?: "numeric" | "decimal";
  step?: number;
};

export type TextAreaProps = FieldProps & { value: string; onChange: (event: ChangeEvent<HTMLTextAreaElement>) => void };

export type CheckboxProps = FieldProps & { checked: boolean; onChange: (event: ChangeEvent<HTMLInputElement>) => void };

export type SelectFieldProps = FieldProps & {
  value: string;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  /** Native <option>s. */
  children: ReactNode;
};

/**
 * Several of a list's options at once, as a native <select multiple>: the selected options' values, in the list's
 * order. A person (and a stepper) picks with the select's own selection, not a custom popup.
 */
export type MultiSelectProps = FieldProps & {
  value: string[];
  onChange: (values: string[]) => void;
  /** Rows shown before the list scrolls (default 4). */
  size?: number;
  /** Native <option>s. */
  children: ReactNode;
};

export type DescriptionListProps = TestId & { items: { label: string; value: ReactNode }[] };

export type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel: string;
  confirmDisabled?: boolean;
  confirmTestId?: string;
};

/** One crumb: a link, or the current page when it has no href. */
export type BreadcrumbsProps = { items: { label: string; href?: string }[]; LinkComponent?: ComponentType<NavLinkProps> };

export type SheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sheet's heading and accessible name. */
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** The action row at the foot. */
  footer?: ReactNode;
  /** On the dialog element. */
  "data-testid"?: string;
};

export type TabsProps = TestId & {
  /** The tablist's accessible name. */
  label: string;
  tabs: { id: string; label: string; count?: number; testId?: string; panel: ReactNode }[];
  value: string;
  onChange: (id: string) => void;
};

/** A status column's dot and a stat's badges use the five tones of a Badge. */
export type BoardColumnProps = { id: string; label: string; tone: BadgeProps["tone"]; count: number; empty?: string; testId?: string; children: ReactNode };
export type BoardProps = TestId & { label: string; columns: BoardColumnProps[] };
export type BoardCardProps = TestId & {
  /** The record's name. Cut to three lines on a card, so the heading carries it whole as a tooltip. */
  title: string;
  /** The title links here (the record's page). */
  href?: string;
  LinkComponent?: ComponentType<NavLinkProps>;
  meta?: ReactNode;
  /** The card's buttons (its moves). */
  actions?: ReactNode;
};

export type StatGridProps = TestId & { label: string; children: ReactNode };
export type StatCardProps = TestId & { label: string; value: ReactNode; href?: string; LinkComponent?: ComponentType<NavLinkProps>; children?: ReactNode };

export type ToastItem = { id: string; tone: "success" | "info" | "warning"; message: string };
export type ToasterProps = { toasts: ToastItem[]; onDismiss: (id: string) => void };

/** Every component and constant a kit provides. */
export type UiKit = {
  /** The kit's name, as the spec's `ui.kit` says it. */
  name: string;
  UiProvider: (props: UiProviderProps) => ReactNode;
  Shell: (props: ShellProps) => ReactNode;
  ModeControl: () => ReactNode;
  Icon: (props: IconProps) => ReactNode;
  PageTransition: (props: PageTransitionProps) => ReactNode;
  PageHeader: (props: PageHeaderProps) => ReactNode;
  Button: (props: ButtonProps) => ReactNode;
  Table: <Row>(props: TableProps<Row>) => ReactNode;
  Badge: (props: BadgeProps) => ReactNode;
  Skeleton: (props: SkeletonProps) => ReactNode;
  EmptyState: (props: EmptyStateProps) => ReactNode;
  Alert: (props: AlertProps) => ReactNode;
  FilterBar: (props: FilterBarProps) => ReactNode;
  Pagination: (props: PaginationProps) => ReactNode;
  Form: (props: FormProps) => ReactNode;
  InlineForm: (props: InlineFormProps) => ReactNode;
  TextField: (props: TextFieldProps) => ReactNode;
  TextArea: (props: TextAreaProps) => ReactNode;
  Checkbox: (props: CheckboxProps) => ReactNode;
  SelectField: (props: SelectFieldProps) => ReactNode;
  MultiSelect: (props: MultiSelectProps) => ReactNode;
  DescriptionList: (props: DescriptionListProps) => ReactNode;
  ConfirmDialog: (props: ConfirmDialogProps) => ReactNode;
  Breadcrumbs: (props: BreadcrumbsProps) => ReactNode;
  Sheet: (props: SheetProps) => ReactNode;
  Tabs: (props: TabsProps) => ReactNode;
  Board: (props: BoardProps) => ReactNode;
  BoardCard: (props: BoardCardProps) => ReactNode;
  StatGrid: (props: StatGridProps) => ReactNode;
  StatCard: (props: StatCardProps) => ReactNode;
  Toaster: (props: ToasterProps) => ReactNode;
};
