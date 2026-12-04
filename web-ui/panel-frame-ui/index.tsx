// The panel-frame-ui kit: the contract in web-ui/contract.ts on our copy of panel-frame-ui, which brings its own
// Motion animations (MotionProvider) and light/dark switch (ThemeProvider). The theme's tokens reach its --pf-*
// variables through kit.css. Copied as is into a `ui.kit: "panel-frame-ui"` app (src/web/ui/index.tsx).
import {
  Alert as PfAlert,
  Badge as PfBadge,
  Button as PfButton,
  Checkbox as PfCheckbox,
  ConfirmDialog as PfConfirmDialog,
  DashboardShell,
  DescriptionList as PfDescriptionList,
  EmptyState as PfEmptyState,
  FilterBar as PfFilterBar,
  Form as PfForm,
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
import "./kit.css";
import type { UiKit } from "./contract.ts";
import { MOTION, THEME } from "./theme.ts";

const UiProvider: UiKit["UiProvider"] = ({ children }) => (
  <ThemeProvider initialTheme={THEME.mode}>
    <MotionProvider level={MOTION}>{children}</MotionProvider>
  </ThemeProvider>
);

const Shell: UiKit["Shell"] = ({ brand, navigation, toolbar, children }) => (
  <DashboardShell brand={brand} navigation={navigation} toolbar={toolbar}>
    {children}
  </DashboardShell>
);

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

const PageHeader: UiKit["PageHeader"] = (props) => <PfPageHeader {...props} />;
const Button: UiKit["Button"] = ({ variant = "primary", type = "button", ...props }) => <PfButton type={type} variant={variant} {...props} />;
const Table: UiKit["Table"] = (props) => <PfTable {...props} />;
const Badge: UiKit["Badge"] = ({ tone, ...props }) => <PfBadge tone={tone === "info" ? "accent" : tone} {...props} />;
const Skeleton: UiKit["Skeleton"] = (props) => <PfSkeleton {...props} />;
const EmptyState: UiKit["EmptyState"] = (props) => <PfEmptyState {...props} />;
const Alert: UiKit["Alert"] = (props) => <PfAlert {...props} />;
const FilterBar: UiKit["FilterBar"] = (props) => <PfFilterBar {...props} />;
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
const DescriptionList: UiKit["DescriptionList"] = (props) => <PfDescriptionList {...props} />;

const ConfirmDialog: UiKit["ConfirmDialog"] = ({ confirmTestId, ...props }) => (
  <PfConfirmDialog {...props} confirmButtonProps={confirmTestId === undefined ? undefined : { "data-testid": confirmTestId }} />
);

export const kit = {
  name: "panel-frame-ui",
  UiProvider,
  Shell,
  navLinkClass: "pf-sidebar-link",
  ModeControl,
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
  DescriptionList,
  ConfirmDialog,
} satisfies UiKit;

export {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterBar,
  Form,
  InlineForm,
  ModeControl,
  PageHeader,
  PageTransition,
  Pagination,
  SelectField,
  Shell,
  Skeleton,
  Table,
  TextArea,
  TextField,
  UiProvider,
};
export const navLinkClass = kit.navLinkClass;
