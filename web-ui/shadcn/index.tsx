// The shadcn kit: the contract in web-ui/contract.ts as shadcn/ui-style components, written into the app as source
// the way shadcn/ui is meant to be used (Tailwind v4 classes, class-variance-authority variants, the cn() helper),
// with native form controls and a native <dialog> in place of Radix, so the DOM contract holds without a headless
// library. Motion comes from motion.tsx. Copied as is into a `ui.kit: "shadcn"` app (src/web/ui/index.tsx).
import { cva } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Children, useEffect, useRef, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import "./theme.css";
import "./styles.css";
import "./text.css";
import type { ColorMode, TableProps, UiKit } from "./contract.ts";
import { useColorMode } from "./mode.ts";
import { enterMotion, motion, MotionLevelProvider, MotionPage, useMotionLevel } from "./motion.tsx";
import { Board, BoardCard, Breadcrumbs, Sheet, StatCard, StatGrid, Tabs, Toaster } from "./layout-parts.tsx";
import { Icon } from "./icon.tsx";
import { NavShell } from "./nav-shell.tsx";
import { MOTION, THEME } from "./theme.ts";
import { createContext, useContext } from "react";

/** shadcn/ui's class joiner: later Tailwind classes win over earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

type ModeValue = ReturnType<typeof useColorMode>;
const ModeContext = createContext<ModeValue | null>(null);

const UiProvider: UiKit["UiProvider"] = ({ children }) => {
  const mode = useColorMode(THEME.mode);
  return (
    <ModeContext.Provider value={mode}>
      <MotionLevelProvider level={MOTION}>{children}</MotionLevelProvider>
    </ModeContext.Provider>
  );
};

/** The shared shell (nav-shell.tsx): the Main <nav>, the rail, the phone drawer. Its look is shell.css, on the theme's tokens. */
const Shell: UiKit["Shell"] = (props) => <NavShell {...props} motion={MOTION} />;

const fieldClass =
  "flex h-9 w-full min-w-0 rounded-sm border border-input bg-card px-3 py-1 text-sm text-foreground shadow-xs outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:border-ring aria-invalid:border-destructive disabled:opacity-50";

const ModeControl: UiKit["ModeControl"] = () => {
  const mode = useContext(ModeContext);
  return (
    <div data-testid="theme">
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <span>Theme</span>
        <select aria-label="Theme" className={cn(fieldClass, "h-8 w-auto")} onChange={(e) => mode?.setMode(e.target.value as ColorMode)} value={mode?.mode ?? THEME.mode}>
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
    </div>
  );
};

const PageTransition: UiKit["PageTransition"] = ({ transitionKey, children }) => (
  <MotionPage transitionKey={transitionKey}>
    <div className="flex flex-col gap-5">{children}</div>
  </MotionPage>
);

const PageHeader: UiKit["PageHeader"] = ({ title, actions }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <h1 className="min-w-0 flex-[1_1_18rem] text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]" title={title}>
      {title}
    </h1>
    {actions ? <div className="flex min-w-0 flex-wrap justify-end gap-2">{actions}</div> : null}
  </div>
);

export const buttonVariants = cva(
  "inline-flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-sm px-4 py-2 text-sm font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90",
        secondary: "border border-input bg-card text-foreground shadow-xs hover:bg-muted",
        danger: "border border-destructive/40 bg-destructive-surface text-destructive shadow-xs hover:bg-destructive-surface/80",
      },
    },
    defaultVariants: { variant: "primary" },
  },
);

const Button: UiKit["Button"] = ({ variant, type = "button", icon, children, ...props }) => (
  <button className={buttonVariants({ variant })} type={type} {...props}>
    {icon ? <Icon name={icon} /> : null}
    {children}
  </button>
);

function Table<Row>({ columns, rows, rowKey, caption, hideCaption = false, empty, ...props }: TableProps<Row>) {
  const level = useMotionLevel();
  const align = (a?: "start" | "end") => (a === "end" ? "text-right" : "text-left");
  return (
    <div aria-label={caption} className="ui-table-region relative w-full rounded-md border bg-card" role="region" tabIndex={0} {...props}>
      <table className="w-full caption-top text-sm">
        <caption className={hideCaption ? "sr-only" : "px-4 pt-3 pb-1 text-left font-semibold"}>{caption}</caption>
        <thead className="border-b">
          <tr>
            {columns.map((c) => (
              <th className={cn("h-10 px-4 align-middle font-medium whitespace-nowrap text-muted-foreground", align(c.align))} key={c.key} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="px-4 py-6 text-center text-muted-foreground" colSpan={columns.length}>
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row, i) => {
              const cells = columns.map((c) => (
                <td className={cn("px-4 py-2.5 align-middle [&_a]:text-primary [&_a]:underline-offset-4 hover:[&_a]:underline", align(c.align), c.align === "end" && "tabular-nums whitespace-nowrap")} key={c.key}>
                  {c.cell(row)}
                </td>
              ));
              const enter = level === "full" ? enterMotion(level, "item", i) : null;
              const rowClass = "border-b transition-colors last:border-0 hover:bg-muted/50";
              return enter ? (
                <motion.tr className={rowClass} key={rowKey(row)} {...enter}>
                  {cells}
                </motion.tr>
              ) : (
                <tr className={rowClass} key={rowKey(row)}>
                  {cells}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

const badgeTones = {
  success: "bg-success-surface text-success border-success/30",
  neutral: "bg-muted text-muted-foreground border-border",
  warning: "bg-warning-surface text-warning border-warning/30",
  danger: "bg-destructive-surface text-destructive border-destructive/30",
  info: "bg-primary/10 text-primary border-primary/30",
} as const;

const Badge: UiKit["Badge"] = ({ tone, children, ...props }) => (
  <span className={cn("inline-block max-w-64 truncate rounded-full border px-2.5 py-0.5 align-middle text-xs font-semibold", badgeTones[tone])} title={typeof children === "string" ? children : undefined} {...props}>
    {children}
  </span>
);

const Skeleton: UiKit["Skeleton"] = ({ style }) => <div aria-hidden="true" className="animate-pulse rounded-md bg-muted" style={style} />;

/** An element that fades in at the kit's motion level (a plain div at none). */
function Enter({ className, children, ...props }: { className: string; children: ReactNode; role?: string; "data-testid"?: string }) {
  const enter = enterMotion(useMotionLevel(), "item");
  if (!enter)
    return (
      <div className={className} {...props}>
        {children}
      </div>
    );
  return (
    <motion.div className={className} {...props} {...enter}>
      {children}
    </motion.div>
  );
}

const EmptyState: UiKit["EmptyState"] = ({ title, description, action, icon }) => (
  <Enter className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-card px-6 py-10 text-center">
    {icon ? (
      <span className="inline-flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Icon name={icon} size="xl" />
      </span>
    ) : null}
    <h2 className="text-lg font-semibold">{title}</h2>
    {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
    {action ? <div>{action}</div> : null}
  </Enter>
);

const alertTones = {
  error: "border-destructive/40 bg-destructive-surface text-destructive",
  info: "border-border bg-card text-foreground",
  success: "border-success/40 bg-success-surface text-success",
  warning: "border-warning/40 bg-warning-surface text-warning",
} as const;

const Alert: UiKit["Alert"] = ({ tone, children, ...props }) => (
  <Enter className={cn("rounded-lg border px-4 py-3 text-sm", alertTones[tone])} role={tone === "error" ? "alert" : "status"} {...props}>
    {children}
  </Enter>
);

const FilterBar: UiKit["FilterBar"] = ({ label, search, actions, onSubmit, children }) => (
  <section aria-label={label}>
    <form aria-label={search ? label : undefined} role={search ? "search" : undefined} className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4" onSubmit={onSubmit}>
      <div className="ui-filter-fields min-w-0 flex-1 items-end gap-3">{children}</div>
      <div className="ml-auto flex gap-2">{actions}</div>
    </form>
  </section>
);

const Pagination: UiKit["Pagination"] = ({ page, hasNext, label, onPageChange }) => (
  <nav aria-label={label} className="flex items-center justify-end gap-3">
    <Button disabled={page <= 1} onClick={() => onPageChange(page - 1)} variant="secondary">
      Previous
    </Button>
    <span aria-live="polite" className="text-sm text-muted-foreground" data-pagination-status="">
      Page {page}
    </span>
    <Button disabled={!hasNext} onClick={() => onPageChange(page + 1)} variant="secondary">
      Next
    </Button>
  </nav>
);

const Form: UiKit["Form"] = ({ onSubmit, noValidate, busy, error, actions, children }) => (
  <form aria-busy={busy || undefined} className="flex max-w-2xl flex-col gap-5 rounded-lg border bg-card p-6" noValidate={noValidate} onSubmit={onSubmit}>
    {error ? (
      <div className="rounded-md border border-destructive/40 bg-destructive-surface px-4 py-3 text-sm text-destructive" role="alert">
        {error}
      </div>
    ) : null}
    <div className="flex flex-col gap-4">{children}</div>
    <div className="flex flex-wrap gap-2">{actions}</div>
  </form>
);

const InlineForm: UiKit["InlineForm"] = ({ children, actions }) => (
  <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
    {Children.map(children, (field) => (
      <div className="min-w-0 flex-[1_1_12rem]">{field}</div>
    ))}
    <div className="flex gap-2">{actions}</div>
  </div>
);

/** A label above the control and its error below it, at `#<id>-error`. */
function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-sm text-destructive" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

const invalid = (id: string, error?: string) => (error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {});

const TextField: UiKit["TextField"] = ({ id, label, error, type = "text", ...props }) => (
  <Field error={error} id={id} label={label}>
    <input className={fieldClass} id={id} type={type} {...invalid(id, error)} {...props} />
  </Field>
);

const TextArea: UiKit["TextArea"] = ({ id, label, error, ...props }) => (
  <Field error={error} id={id} label={label}>
    <textarea className={cn(fieldClass, "h-auto min-h-24 py-2")} id={id} {...invalid(id, error)} {...props} />
  </Field>
);

const Checkbox: UiKit["Checkbox"] = ({ id, label, error, ...props }) => (
  <div className="flex flex-col gap-1.5">
    <div className="flex items-center gap-2">
      <input className="size-4 rounded-sm border-input accent-[var(--ui-accent)]" id={id} type="checkbox" {...invalid(id, error)} {...props} />
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
    </div>
    {error ? (
      <p className="text-sm text-destructive" id={`${id}-error`}>
        {error}
      </p>
    ) : null}
  </div>
);

const SelectField: UiKit["SelectField"] = ({ id, label, error, children, ...props }) => (
  <Field error={error} id={id} label={label}>
    <select className={fieldClass} id={id} {...invalid(id, error)} {...props}>
      {children}
    </select>
  </Field>
);

const MultiSelect: UiKit["MultiSelect"] = ({ id, label, error, value, onChange, size = 4, children, ...props }) => (
  <Field error={error} id={id} label={label}>
    <select className={cn(fieldClass, "h-auto py-1")} id={id} multiple onChange={(e) => onChange(Array.from(e.target.selectedOptions, (o) => o.value))} size={size} value={value} {...invalid(id, error)} {...props}>
      {children}
    </select>
  </Field>
);

const DescriptionList: UiKit["DescriptionList"] = ({ items, ...props }) => (
  <dl className="ui-dl gap-x-6 gap-y-2 rounded-lg border bg-card p-6 text-sm [&_a]:text-primary" {...props}>
    {items.flatMap((item, i) => [
      <dt className="min-w-0 font-medium text-muted-foreground [overflow-wrap:anywhere]" key={`t${i}`}>
        {item.label}
      </dt>,
      <dd className="m-0" key={`d${i}`}>
        {item.value}
      </dd>,
    ])}
  </dl>
);

const ConfirmDialog: UiKit["ConfirmDialog"] = ({ open, onOpenChange, onConfirm, title, description, confirmLabel, confirmDisabled, confirmTestId }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const enter = enterMotion(useMotionLevel(), "panel");
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      aria-labelledby="confirm-title"
      className="m-auto w-full max-w-md rounded-lg border bg-card p-0 text-foreground shadow-dialog backdrop:bg-black/50"
      onCancel={(e) => {
        e.preventDefault();
        onOpenChange(false);
      }}
      ref={ref}
      role="alertdialog"
    >
      <motion.div className="flex flex-col gap-4 p-6" key={open ? "open" : "closed"} {...(enter && open ? enter : {})}>
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-lg font-semibold" id="confirm-title">
            {title}
          </h2>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        <div className="ui-dialog-actions flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)} variant="secondary">
            Cancel
          </Button>
          <Button data-testid={confirmTestId} disabled={confirmDisabled} onClick={onConfirm} variant="danger">
            {confirmLabel}
          </Button>
        </div>
      </motion.div>
    </dialog>
  );
};

export const kit = {
  name: "shadcn",
  UiProvider,
  Shell,
  ModeControl,
  Icon,
  PageTransition,
  PageHeader,
  Button,
  Table,
  Badge,
  Skeleton,
  EmptyState,
  Alert,
  FilterBar,
  Pagination,
  Form,
  InlineForm,
  TextField,
  TextArea,
  Checkbox,
  SelectField,
  MultiSelect,
  DescriptionList,
  ConfirmDialog,
  Breadcrumbs,
  Sheet,
  Tabs,
  Board,
  BoardCard,
  StatGrid,
  StatCard,
  Toaster,
} satisfies UiKit;

export {
  Alert,
  Badge,
  Board,
  BoardCard,
  Breadcrumbs,
  Button,
  Checkbox,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  Icon,
  InlineForm,
  ModeControl,
  MultiSelect,
  PageHeader,
  PageTransition,
  Pagination,
  SelectField,
  Sheet,
  Shell,
  Skeleton,
  StatCard,
  StatGrid,
  Table,
  Tabs,
  TextArea,
  TextField,
  Toaster,
  UiProvider,
};
