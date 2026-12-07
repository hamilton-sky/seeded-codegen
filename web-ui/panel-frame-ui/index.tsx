// The panel-frame-ui kit: the contract in web-ui/contract.ts on our copy of panel-frame-ui, which brings its own
// Motion animations (MotionProvider) and light/dark switch (ThemeProvider). The theme's tokens reach its --pf-*
// variables through kit.css. Copied as is into a `ui.kit: "panel-frame-ui"` app (src/web/ui/index.tsx).
import {
  Alert as PfAlert,
  Badge as PfBadge,
  Button as PfButton,
  Checkbox as PfCheckbox,
  ConfirmDialog as PfConfirmDialog,
  DescriptionList as PfDescriptionList,
  EmptyState as PfEmptyState,
  FilterBar as PfFilterBar,
  Form as PfForm,
  Icon as PfIcon,
  MotionProvider,
  PageHeader as PfPageHeader,
  PageTransition as PfPageTransition,
  Pagination as PfPagination,
  SelectField as PfSelectField,
  Skeleton as PfSkeleton,
  Table as PfTable,
  TextArea as PfTextArea,
  TextField as PfTextField,
  ThemeProvider,
  ThemeSelect,
  useTheme,
} from "panel-frame-ui";
import "panel-frame-ui/styles.css";
import "./theme.css";
import "./text.css";
import "./kit.css";
import type { UiKit } from "./contract.ts";
import { Board, BoardCard, Breadcrumbs, Sheet, StatCard, StatGrid, Tabs, Toaster } from "./layout-parts.tsx";
import { glyphOf } from "./icon.tsx";
import { NavShell } from "./nav-shell.tsx";
import { MOTION, THEME } from "./theme.ts";

const UiProvider: UiKit["UiProvider"] = ({ children }) => (
  <ThemeProvider initialTheme={THEME.mode}>
    <MotionProvider level={MOTION}>{children}</MotionProvider>
  </ThemeProvider>
);

/**
 * The package's DashboardShell is not used: its collapsed sidebar is `inert` and empty, its landmark is an <aside>
 * with no <nav>, and its drawer breakpoint is 780px. This is the shared shell (nav-shell.tsx), which reads the same
 * --pf-* tokens through theme.css; every other component is the package's.
 */
const Shell: UiKit["Shell"] = (props) => <NavShell {...props} motion={MOTION} />;

/** panel-frame-ui's ThemeSelect, named by its visible label. */
const ModeControl: UiKit["ModeControl"] = () => {
  const { theme, setTheme } = useTheme();
  return (
    <div data-testid="theme">
      <ThemeSelect aria-label="Theme" label="Theme" onChange={setTheme} value={theme} />
    </div>
  );
};

const PageTransition: UiKit["PageTransition"] = ({ transitionKey, children }) => <PfPageTransition transitionKey={transitionKey}>{children}</PfPageTransition>;

/** The title in a span with a title, so a heading clamped to three lines still shows its full text on hover. */
const PageHeader: UiKit["PageHeader"] = ({ title, actions }) => <PfPageHeader actions={actions} title={<span title={title}>{title}</span>} />;
/** panel-frame-ui's Icon over the app's Lucide glyphs (icons.ts); an unknown name draws nothing. */
const Icon: UiKit["Icon"] = ({ name, size, label }) => {
  const glyph = glyphOf(name);
  return glyph ? <PfIcon icon={glyph} label={label} size={size} /> : null;
};
const Button: UiKit["Button"] = ({ variant = "primary", type = "button", icon, ...props }) => <PfButton icon={glyphOf(icon)} type={type} variant={variant} {...props} />;
/** In a keyboard-scrollable region named by the caption: a wide table scrolls inside it (WCAG 1.4.10). */
const Table: UiKit["Table"] = ({ caption, ...props }) => (
  <div aria-label={caption} className="ui-table-region" role="region" tabIndex={0}>
    <PfTable caption={caption} {...props} />
  </div>
);
/** The text in a title, so a badge cut short still shows its full text on hover; the kit has no "info" tone, its accent is the nearest. */
const Badge: UiKit["Badge"] = ({ children, tone, ...props }) => (
  <PfBadge title={typeof children === "string" ? children : undefined} tone={tone === "info" ? "accent" : tone} {...props}>
    {children}
  </PfBadge>
);
const Skeleton: UiKit["Skeleton"] = (props) => <PfSkeleton {...props} />;
const EmptyState: UiKit["EmptyState"] = ({ icon, ...props }) => <PfEmptyState icon={glyphOf(icon)} {...props} />;
const Alert: UiKit["Alert"] = (props) => <PfAlert {...props} />;
/** A search bar is wrapped in a search landmark: the kit's own bar is a labelled form. */
const FilterBar: UiKit["FilterBar"] = ({ search, ...props }) =>
  search ? (
    <div role="search">
      <PfFilterBar {...props} />
    </div>
  ) : (
    <PfFilterBar {...props} />
  );
const Pagination: UiKit["Pagination"] = (props) => <PfPagination {...props} />;
const Form: UiKit["Form"] = (props) => <PfForm {...props} />;

const InlineForm: UiKit["InlineForm"] = ({ children, actions }) => (
  <div className="pf-filter-bar-form">
    {children}
    <div className="pf-filter-bar-actions">{actions}</div>
  </div>
);

const TextField: UiKit["TextField"] = (props) => <PfTextField {...props} />;
const TextArea: UiKit["TextArea"] = (props) => <PfTextArea {...props} />;
const Checkbox: UiKit["Checkbox"] = (props) => <PfCheckbox {...props} />;
const SelectField: UiKit["SelectField"] = (props) => <PfSelectField {...props} />;
const MultiSelect: UiKit["MultiSelect"] = ({ value, onChange, size = 4, children, ...props }) => (
  <PfSelectField {...props} multiple onChange={(e) => onChange(Array.from(e.target.selectedOptions, (o) => o.value))} size={size} value={value}>
    {children}
  </PfSelectField>
);
const DescriptionList: UiKit["DescriptionList"] = (props) => <PfDescriptionList {...props} />;

/** The title in a span with a title: a record's name can be long, the heading is cut at three lines, and the full text is on hover. */
const ConfirmDialog: UiKit["ConfirmDialog"] = ({ confirmTestId, title, ...props }) => (
  <PfConfirmDialog {...props} title={<span title={title}>{title}</span>} confirmButtonProps={confirmTestId === undefined ? undefined : { "data-testid": confirmTestId }} />
);

export const kit = {
  name: "panel-frame-ui",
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
