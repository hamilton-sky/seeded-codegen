// The layout components of the panel-frame-ui and shadcn kits: Breadcrumbs, Sheet, Tabs, Board and BoardCard, StatGrid
// and StatCard, and the Toaster. The DOM and keyboard rules are in web-ui/contract.ts; the look is layout-parts.css, which
// reads the theme's --ui-* tokens, so both kits draw them the same way. MUI draws its own. Copied beside those kits'
// adapters (src/web/ui/layout-parts.tsx).
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import "./layout-parts.css";
import type { BoardCardProps, BoardProps, BreadcrumbsProps, NavLinkProps, SheetProps, StatCardProps, StatGridProps, TabsProps, ToasterProps } from "./contract.ts";

const PlainLink = ({ to, ...props }: NavLinkProps) => <a href={to} {...props} />;

export function Breadcrumbs({ items, LinkComponent = PlainLink }: BreadcrumbsProps) {
  return (
    <nav aria-label="Breadcrumb" className="cg-crumbs">
      <ol>
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${i}-${item.label}`}>
              {item.href !== undefined && !last ? (
                <LinkComponent className="cg-crumb-link" title={item.label} to={item.href}>
                  {item.label}
                </LinkComponent>
              ) : (
                <span aria-current={last ? "page" : undefined} className="cg-crumb-current" title={item.label}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** A modal <dialog> on the inline-end edge (full screen on a phone). Mount it while it is open; closing unmounts it and the browser returns focus to what opened it. */
export function Sheet({ open, onOpenChange, title, description, children, footer, ...props }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);
  return (
    <dialog
      aria-labelledby={heading}
      aria-modal="true"
      className="cg-sheet"
      data-testid={props["data-testid"]}
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
      ref={ref}
      role="dialog"
    >
      <div className="cg-sheet-panel">
        <header className="cg-sheet-head">
          <h2 id={heading} title={title}>
            {title}
          </h2>
          <button aria-label="Close" className="cg-sheet-close" data-testid="sheet-close" onClick={() => onOpenChange(false)} type="button">
            <span aria-hidden="true">×</span>
          </button>
        </header>
        {description ? <p className="cg-sheet-description">{description}</p> : null}
        <div className="cg-sheet-body">{children}</div>
        {footer ? <footer className="cg-sheet-foot">{footer}</footer> : null}
      </div>
    </dialog>
  );
}

export function Tabs({ label, tabs, value, onChange, ...props }: TabsProps) {
  const base = useId();
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const go = (id: string | undefined) => {
    if (id === undefined) return;
    onChange(id);
    buttons.current[id]?.focus();
  };
  const keys = (event: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.id === value);
    if (event.key === "ArrowRight") go(tabs[(at + 1) % tabs.length]?.id);
    else if (event.key === "ArrowLeft") go(tabs[(at - 1 + tabs.length) % tabs.length]?.id);
    else if (event.key === "Home") go(tabs[0]?.id);
    else if (event.key === "End") go(tabs[tabs.length - 1]?.id);
    else return;
    event.preventDefault();
  };
  return (
    <div className="cg-tabs" data-testid={props["data-testid"]}>
      <div aria-label={label} className="cg-tablist" onKeyDown={keys} role="tablist">
        {tabs.map((t) => (
          <button
            aria-controls={`${base}-panel-${t.id}`}
            aria-selected={t.id === value}
            className="cg-tab"
            data-testid={t.testId}
            id={`${base}-tab-${t.id}`}
            key={t.id}
            onClick={() => onChange(t.id)}
            ref={(el) => {
              buttons.current[t.id] = el;
            }}
            role="tab"
            tabIndex={t.id === value ? 0 : -1}
            type="button"
          >
            <span className="cg-tab-label">{t.label}</span>
            {t.count !== undefined ? <span className="cg-tab-count">{t.count}</span> : null}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div aria-labelledby={`${base}-tab-${t.id}`} className="cg-tabpanel" hidden={t.id !== value} id={`${base}-panel-${t.id}`} key={t.id} role="tabpanel" tabIndex={0}>
          {t.panel}
        </div>
      ))}
    </div>
  );
}

export function Board({ label, columns, ...props }: BoardProps) {
  const base = useId();
  return (
    <div aria-label={label} className="cg-board" data-testid={props["data-testid"]} role="region" tabIndex={0}>
      {columns.map((c) => (
        <section aria-labelledby={`${base}-${c.id}`} className="cg-board-col" data-state={c.id} data-testid={c.testId} key={c.id}>
          <header className="cg-board-head">
            <span aria-hidden="true" className="cg-dot" data-tone={c.tone} />
            <h2 id={`${base}-${c.id}`} title={c.label}>
              {c.label}
            </h2>
            <span className="cg-board-count">{c.count}</span>
          </header>
          <div className="cg-board-cards">{c.count > 0 ? c.children : <p className="cg-board-empty">{c.empty ?? "Nothing here"}</p>}</div>
        </section>
      ))}
    </div>
  );
}

export function BoardCard({ title, href, LinkComponent = PlainLink, meta, actions, ...props }: BoardCardProps): ReactNode {
  return (
    <article className="cg-card" data-testid={props["data-testid"]}>
      <h3 className="cg-card-title" title={title}>{href !== undefined ? <LinkComponent to={href}>{title}</LinkComponent> : title}</h3>
      {meta ? <div className="cg-card-meta">{meta}</div> : null}
      {actions ? <div className="cg-card-actions">{actions}</div> : null}
    </article>
  );
}

export function StatGrid({ label, children, ...props }: StatGridProps) {
  return (
    <div aria-label={label} className="cg-stats" data-testid={props["data-testid"]} role="group">
      {children}
    </div>
  );
}

export function StatCard({ label, value, href, LinkComponent = PlainLink, children, ...props }: StatCardProps) {
  const head = (
    <>
      <span className="cg-stat-label" title={label}>
        {label}
      </span>
      <span className="cg-stat-value">{value}</span>
    </>
  );
  return (
    <div className="cg-stat" data-testid={props["data-testid"]}>
      {href !== undefined ? (
        <LinkComponent className="cg-stat-link" to={href}>
          {head}
        </LinkComponent>
      ) : (
        <div className="cg-stat-link">{head}</div>
      )}
      {children ? <div className="cg-stat-more">{children}</div> : null}
    </div>
  );
}

export function Toaster({ toasts, onDismiss }: ToasterProps) {
  return (
    <div aria-live="polite" className="cg-toaster" role="status">
      {toasts.map((t) => (
        <div className="cg-toast" data-testid="toast" data-tone={t.tone} key={t.id}>
          <span className="cg-toast-message">{t.message}</span>
          <button aria-label="Dismiss" className="cg-toast-close" data-testid="toast-dismiss" onClick={() => onDismiss(t.id)} type="button">
            <span aria-hidden="true">×</span>
          </button>
        </div>
      ))}
    </div>
  );
}
