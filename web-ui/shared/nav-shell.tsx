// The Shell of the panel-frame-ui and shadcn kits: a side panel with the Main <nav>, a rail when collapsed, a modal
// drawer on phones, and a top bar. The rules are in web-ui/contract.ts (Shell); the look is shell.css, which reads the
// theme's --ui-* tokens, so each kit's adapter only picks the motion level and wraps this. MUI draws its own with Drawer.
// Copied beside those kits' adapters (src/web/ui/nav-shell.tsx).
import { useCallback, useRef, useState, type ReactNode } from "react";
import "./shell.css";
import type { MotionLevel, NavLinkProps, ShellProps } from "./contract.ts";
import { Icon } from "./icon.tsx";
import { navInitial, useModalDrawer, useNavCollapsed, usePhone } from "./shell-state.ts";

const PlainLink = ({ to, ...props }: NavLinkProps) => <a href={to} {...props} />;

function Chevron({ collapsed }: { collapsed: boolean }): ReactNode {
  return (
    <svg aria-hidden="true" fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width="16">
      <path d={collapsed ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} />
    </svg>
  );
}

export function NavShell({ brand, nav, layout, LinkComponent = PlainLink, toolbar, children, motion }: ShellProps & { motion: MotionLevel }) {
  const [stored, setCollapsed] = useNavCollapsed();
  const top = layout === "topbar";
  // A top bar has no rail to fold to: the stored choice is the side panel's and stays as it was.
  const collapsed = stored && !top;
  const [open, setOpen] = useState(false);
  const phone = usePhone();
  const drawer = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const drawerOpen = open && phone;
  useModalDrawer(drawerOpen, close, drawer, page, menuButton);
  const sidebar = (
    <div
      aria-label={drawerOpen ? "Main menu" : undefined}
      aria-modal={drawerOpen || undefined}
      className="cg-sidebar"
      id="cg-sidebar"
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a[href]")) close();
      }}
      ref={drawer}
      role={drawerOpen ? "dialog" : undefined}
      tabIndex={-1}
    >
      <div className="cg-sidebar-head">
        <span className="cg-brand" title={brand}>
          {brand}
        </span>
        {top ? null : (
          <button aria-controls="cg-sidebar" aria-expanded={!collapsed} aria-label={collapsed ? "Expand menu" : "Collapse menu"} className="cg-icon-button cg-collapse-toggle" data-testid="nav-collapse-toggle" onClick={() => setCollapsed(!collapsed)} type="button">
            <Chevron collapsed={collapsed} />
          </button>
        )}
        <button aria-label="Close menu" className="cg-icon-button cg-drawer-close" onClick={close} type="button">
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <nav aria-label="Main" className="cg-nav">
        {nav.items.map((item) => (
          <LinkComponent
            aria-current={item.current ? "page" : undefined}
            className="cg-link"
            data-testid={item.testId}
            data-tip={item.label}
            key={item.href}
            title={(collapsed || top) && !phone ? undefined : item.label}
            to={item.href}
          >
            <span aria-hidden="true" className="cg-link-icon">
              {item.icon ? <Icon name={item.icon} /> : navInitial(item.label)}
            </span>
            <span className="cg-link-label">{item.label}</span>
          </LinkComponent>
        ))}
      </nav>
    </div>
  );
  const scrim = drawerOpen ? <button aria-label="Close menu" className="cg-scrim" onClick={close} tabIndex={-1} type="button" /> : null;
  const menu = (
    <button
      aria-controls="cg-sidebar"
      aria-expanded={drawerOpen}
      aria-label="Open menu"
      className="cg-icon-button cg-menu-button"
      data-testid="nav-menu-button"
      onClick={() => setOpen(true)}
      ref={menuButton}
      type="button"
    >
      <svg aria-hidden="true" fill="none" height="20" stroke="currentColor" strokeLinecap="round" strokeWidth="2" viewBox="0 0 24 24" width="20">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    </button>
  );
  const phoneBrand = (
    <span className="cg-topbar-brand" title={brand}>
      {brand}
    </span>
  );
  const skip = (
    <a className="cg-skip" href="#cg-main">
      Skip to content
    </a>
  );
  const main = (
    <main className="cg-main" id="cg-main" tabIndex={-1}>
      {children}
    </main>
  );
  if (top) {
    // One bar across the top: the side panel's element sits inside it (a row of links from 768px, the drawer below), so
    // the drawer, its scrim and the toolbar share the bar's stacking context.
    return (
      <div className="cg-shell" data-collapsed="false" data-layout="topbar" data-motion={motion} data-open={drawerOpen}>
        {skip}
        <header className="cg-topbar">
          {menu}
          {phoneBrand}
          {sidebar}
          {scrim}
          <div className="cg-toolbar">{toolbar}</div>
        </header>
        <div className="cg-page" ref={page}>
          {main}
        </div>
      </div>
    );
  }
  return (
    <div className="cg-shell" data-collapsed={collapsed} data-layout="sidebar" data-motion={motion} data-open={drawerOpen}>
      {skip}
      {sidebar}
      {scrim}
      <div className="cg-page" ref={page}>
        <header className="cg-topbar">
          {menu}
          {phoneBrand}
          <div className="cg-toolbar">{toolbar}</div>
        </header>
        {main}
      </div>
    </div>
  );
}
