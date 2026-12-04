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
// - ModeControl: a control labelled "Theme" inside data-testid="theme", offering System, Light and Dark. The choice
//   is kept in localStorage "panel-frame-theme" and applied as <html data-theme="light|dark|system"> before paint.
import type { ChangeEvent, CSSProperties, FormEvent, Key, ReactNode } from "react";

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

export type ShellProps = {
  brand: string;
  /** The navigation links (the runtime's <Link>s, with `navLinkClass`). */
  navigation: ReactNode;
  toolbar: ReactNode;
  children: ReactNode;
};

export type PageTransitionProps = { transitionKey: string; children: ReactNode };

export type ButtonProps = TestId & {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: "primary" | "secondary" | "danger";
  disabled?: boolean;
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
export type EmptyStateProps = { title: string; description?: ReactNode; action?: ReactNode };
export type AlertProps = TestId & { tone: "error" | "info" | "success" | "warning"; children: ReactNode };

export type FilterBarProps = {
  label: string;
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
  type?: "text" | "email" | "date" | "number";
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

/** Every component and constant a kit provides. */
export type UiKit = {
  /** The kit's name, as the spec's `ui.kit` says it. */
  name: string;
  UiProvider: (props: UiProviderProps) => ReactNode;
  Shell: (props: ShellProps) => ReactNode;
  /** The className the shell's navigation links take. */
  navLinkClass: string;
  ModeControl: () => ReactNode;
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
  DescriptionList: (props: DescriptionListProps) => ReactNode;
  ConfirmDialog: (props: ConfirmDialogProps) => ReactNode;
};
