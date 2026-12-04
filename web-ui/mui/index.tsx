// The MUI kit: the contract in web-ui/contract.ts on Material UI (@mui/material with Emotion). The theme's tokens
// become an MUI theme (palette per light/dark, shape, spacing, typography), so a spec's theme restyles MUI's own
// components. Form controls stay native where the contract needs them (NativeSelect, the checkbox <input>), and the
// delete confirmation is MUI's Dialog with role="alertdialog". Motion comes from motion.tsx.
// Copied as is into a `ui.kit: "mui"` app (src/web/ui/index.tsx).
import {
  Alert as MuiAlert,
  AppBar,
  Box,
  Button as MuiButton,
  Checkbox as MuiCheckbox,
  Chip,
  createTheme,
  CssBaseline,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Drawer,
  FormControl,
  FormControlLabel,
  FormHelperText,
  IconButton,
  InputLabel,
  NativeSelect,
  Paper,
  Skeleton as MuiSkeleton,
  Stack,
  Table as MuiTable,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField as MuiTextField,
  ThemeProvider,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { Children, createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import "./theme.css";
import "./text.css";
import type { ColorMode, NavLinkProps, TableProps, ThemeColors, UiKit } from "./contract.ts";
import { useColorMode } from "./mode.ts";
import { enterMotion, motion, MotionLevelProvider, MotionPage, useMotionLevel } from "./motion.tsx";
import { navInitial, useNavCollapsed } from "./shell-state.ts";
import { MOTION, THEME } from "./theme.ts";

type ModeValue = ReturnType<typeof useColorMode>;
const ModeContext = createContext<ModeValue | null>(null);

/** The theme's tokens as an MUI theme for one mode. */
function muiTheme(colors: ThemeColors, mode: "light" | "dark") {
  return createTheme({
    palette: {
      mode,
      primary: { main: colors.accent, contrastText: colors.onAccent },
      error: { main: colors.danger, contrastText: colors.onAccent },
      success: { main: colors.success },
      warning: { main: colors.warning },
      background: { default: colors.background, paper: colors.surface },
      text: { primary: colors.text, secondary: colors.muted },
      divider: colors.border,
    },
    // One phone breakpoint everywhere: md is 768px (MUI's own is 900), so `down("md")` is a phone.
    breakpoints: { values: { xs: 0, sm: 480, md: 768, lg: 1024, xl: 1440 } },
    shape: { borderRadius: THEME.radius.sm },
    spacing: 8 * THEME.density,
    typography: { fontFamily: THEME.font, button: { textTransform: "none", fontWeight: 600 } },
    components: {
      MuiPaper: { defaultProps: { variant: "outlined" }, styleOverrides: { root: { borderRadius: THEME.radius.md } } },
      MuiDialog: { styleOverrides: { paper: { borderRadius: THEME.radius.lg } } },
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiTableCell: { styleOverrides: { head: { color: colors.muted, fontWeight: 700 } } },
    },
  });
}

const UiProvider: UiKit["UiProvider"] = ({ children }) => {
  const mode = useColorMode(THEME.mode);
  const theme = useMemo(() => muiTheme(THEME[mode.resolved], mode.resolved), [mode.resolved]);
  return (
    <ModeContext.Provider value={mode}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <MotionLevelProvider level={MOTION}>{children}</MotionLevelProvider>
      </ThemeProvider>
    </ModeContext.Provider>
  );
};

const DRAWER = 240;
const RAIL = 64;
const navLinkClass = "mui-nav-link";
const PlainLink = ({ to, ...props }: NavLinkProps) => <a href={to} {...props} />;

/** The label stays in the DOM (the link keeps its name) but leaves the layout: the rail shows the icon only. */
const visuallyHidden = { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" } as const;

const Shell: UiKit["Shell"] = ({ brand, nav, LinkComponent = PlainLink, toolbar, children }) => {
  const theme = useTheme();
  const level = useMotionLevel();
  // A phone is narrower than md (768px): the drawer is temporary there and permanent from md up.
  const phone = useMediaQuery(theme.breakpoints.down("md"), { noSsr: true });
  const [collapsed, setCollapsed] = useNavCollapsed();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!phone) setOpen(false);
  }, [phone]);
  const rail = collapsed && !phone;
  const width = rail ? RAIL : DRAWER;
  const phoneOnly = { display: { xs: "inline-flex", md: "none" } };
  const deskOnly = { display: { xs: "none", md: "inline-flex" } };
  return (
    <Box sx={{ display: "flex", minHeight: "100dvh" }}>
      <Drawer
        onClose={close}
        open={phone ? open : true}
        slotProps={{
          paper: { id: "cg-sidebar", "aria-label": phone && open ? "Main menu" : undefined, sx: { width: phone ? `min(300px, 100vw - 56px)` : width, boxSizing: "border-box", overflowX: "hidden", border: 0, borderRadius: 0, borderInlineEnd: 1, borderColor: "divider", transition: level === "none" ? "none" : theme.transitions.create("width", { duration: 180 }) } },
          root: { keepMounted: true },
        }}
        sx={{
          width: phone ? 0 : width,
          flexShrink: 0,
          transition: level === "none" ? "none" : theme.transitions.create("width", { duration: 180 }),
          [`& .${navLinkClass}`]: { position: "relative", display: "flex", alignItems: "center", gap: 1.5, minWidth: 0, minHeight: { xs: 44, md: 0 }, px: 1.5, py: 1, mx: 1, borderRadius: 1, color: "text.secondary", textDecoration: "none", fontWeight: 500, ...(rail ? { justifyContent: "center", px: 0, minHeight: 0 } : {}) },
          [`& .${navLinkClass}:hover`]: { bgcolor: "action.hover", color: "text.primary" },
          [`& .${navLinkClass}[aria-current="page"]`]: { bgcolor: "action.selected", color: "primary.main" },
          [`& .${navLinkClass} .mui-nav-icon`]: { display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "0 0 24px", width: 24, height: 24, borderRadius: 1, fontSize: 11, fontWeight: 700, bgcolor: "action.selected" },
          [`& .${navLinkClass}[aria-current="page"] .mui-nav-icon`]: { bgcolor: "primary.main", color: "primary.contrastText" },
          [`& .${navLinkClass} .mui-nav-label`]: rail ? visuallyHidden : { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: { xs: "normal", md: "nowrap" }, overflowWrap: { xs: "anywhere", md: "normal" } },
        }}
        variant={phone ? "temporary" : "permanent"}
      >
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: rail ? "center" : "space-between", gap: 1, minHeight: 56, px: rail ? 0 : 2.5, flexDirection: rail ? "column" : "row" }}>
          {rail ? null : (
            <Typography component="div" noWrap sx={{ minWidth: 0, fontWeight: 700 }} title={brand} variant="h6">
              {brand}
            </Typography>
          )}
          <IconButton aria-controls="cg-sidebar" aria-expanded={!collapsed} aria-label={collapsed ? "Expand menu" : "Collapse menu"} data-testid="nav-collapse-toggle" onClick={() => setCollapsed(!collapsed)} size="small" sx={deskOnly}>
            <span aria-hidden="true">{collapsed ? "›" : "‹"}</span>
          </IconButton>
          <IconButton aria-label="Close menu" onClick={close} sx={phoneOnly}>
            <span aria-hidden="true">×</span>
          </IconButton>
        </Box>
        <Box
          aria-label="Main"
          component="nav"
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("a[href]")) close();
          }}
          sx={{ display: "flex", flexDirection: "column", gap: 0.5, pb: 2 }}
        >
          {nav.items.map((item) => (
            <Tooltip disableFocusListener={!rail} disableHoverListener={!rail} disableTouchListener key={item.href} placement="right" title={item.label}>
              <LinkComponent aria-current={item.current ? "page" : undefined} className={navLinkClass} data-testid={item.testId} to={item.href}>
                <span aria-hidden="true" className="mui-nav-icon">
                  {item.icon ?? navInitial(item.label)}
                </span>
                <span className="mui-nav-label">{item.label}</span>
              </LinkComponent>
            </Tooltip>
          ))}
        </Box>
      </Drawer>
      <Box sx={{ display: "flex", flexDirection: "column", flexGrow: 1, minWidth: 0 }}>
        <AppBar color="inherit" elevation={0} position="sticky" sx={{ border: 0, borderRadius: 0, borderBottom: 1, borderColor: "divider" }} variant="elevation">
          {/* The toolbar holds controls (a sign-in form, the theme), not panels: no card around them. On a phone it
              wraps under the menu button and the brand. */}
          <Toolbar sx={{ flexWrap: "wrap", gap: 1.5, py: 1, justifyContent: { xs: "flex-start", md: "flex-end" } }}>
            <IconButton aria-controls="cg-sidebar" aria-expanded={open} aria-label="Open menu" data-testid="nav-menu-button" edge="start" onClick={() => setOpen(true)} sx={phoneOnly}>
              <svg aria-hidden="true" fill="none" height="20" stroke="currentColor" strokeLinecap="round" strokeWidth="2" viewBox="0 0 24 24" width="20">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </IconButton>
            <Typography component="div" noWrap sx={{ display: { xs: "block", md: "none" }, flex: "1 1 0", minWidth: 0, fontWeight: 700 }} title={brand} variant="h6">
              {brand}
            </Typography>
            <Box
              sx={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 2,
                minWidth: 0,
                flex: { xs: "1 1 100%", md: "0 1 auto" },
                "& .MuiPaper-root": { p: 0, bgcolor: "transparent", boxShadow: "none", border: 0, backgroundImage: "none" },
                "& .MuiStack-root": { flexWrap: "wrap", alignItems: "center" },
              }}
            >
              {toolbar}
            </Box>
          </Toolbar>
        </AppBar>
        <Box component="main" id="cg-main" sx={{ flexGrow: 1, minWidth: 0, width: "100%", maxWidth: "76rem", mx: "auto", p: { xs: 2, md: 3 } }}>
          {children}
        </Box>
      </Box>
    </Box>
  );
};

const ModeControl: UiKit["ModeControl"] = () => {
  const mode = useContext(ModeContext);
  return (
    <div data-testid="theme">
      <FormControl size="small" variant="standard">
        <InputLabel htmlFor="ui-theme-mode" shrink>
          Theme
        </InputLabel>
        <NativeSelect inputProps={{ id: "ui-theme-mode", "aria-label": "Theme" }} onChange={(e) => mode?.setMode(e.target.value as ColorMode)} value={mode?.mode ?? THEME.mode}>
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </NativeSelect>
      </FormControl>
    </div>
  );
};

const PageTransition: UiKit["PageTransition"] = ({ transitionKey, children }) => (
  <MotionPage transitionKey={transitionKey}>
    <Stack spacing={2.5}>{children}</Stack>
  </MotionPage>
);

const PageHeader: UiKit["PageHeader"] = ({ title, actions }) => (
  <Stack direction="row" sx={{ alignItems: "flex-start", flexWrap: "wrap", gap: 1.5, justifyContent: "space-between" }}>
    <Typography component="h1" sx={{ flex: "1 1 18rem", minWidth: 0, fontWeight: 700, overflowWrap: "anywhere", fontSize: { xs: "1.5rem", md: "2rem" } }} title={title} variant="h4">
      {title}
    </Typography>
    {actions ? (
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, justifyContent: "flex-end", minWidth: 0 }}>
        {actions}
      </Stack>
    ) : null}
  </Stack>
);

const Button: UiKit["Button"] = ({ variant = "primary", type = "button", children, onClick, disabled, ...props }) => (
  <MuiButton
    color={variant === "danger" ? "error" : "primary"}
    disabled={disabled}
    onClick={onClick}
    type={type}
    variant={variant === "primary" ? "contained" : "outlined"}
    {...props}
  >
    {children}
  </MuiButton>
);

function Table<Row>({ columns, rows, rowKey, caption, hideCaption = false, empty, ...props }: TableProps<Row>) {
  const level = useMotionLevel();
  const align = (a?: "start" | "end") => (a === "end" ? "right" : "left");
  return (
    <TableContainer aria-label={caption} className="ui-table-region" component={Paper} role="region" tabIndex={0} {...props}>
      <MuiTable size={THEME.density < 0.9 ? "small" : "medium"}>
        <caption style={hideCaption ? { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" } : { captionSide: "top", fontWeight: 700 }}>
          {caption}
        </caption>
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell align={align(c.align)} key={c.key} scope="col">
                {c.header}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell align="center" colSpan={columns.length} sx={{ color: "text.secondary" }}>
                {empty}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row, i) => {
              const cells = columns.map((c) => (
                <TableCell align={align(c.align)} key={c.key} sx={{ maxWidth: "28rem", overflowWrap: "anywhere", "& a": { color: "primary.main" }, ...(c.align === "end" ? { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } : {}) }}>
                  {c.cell(row)}
                </TableCell>
              ));
              const enter = level === "full" ? enterMotion(level, "item", i) : null;
              return enter ? (
                <TableRow component={motion.tr} hover key={rowKey(row)} {...enter}>
                  {cells}
                </TableRow>
              ) : (
                <TableRow hover key={rowKey(row)}>
                  {cells}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </MuiTable>
    </TableContainer>
  );
}

const Badge: UiKit["Badge"] = ({ tone, children, ...props }) => (
  <Chip color={tone === "danger" ? "error" : tone === "neutral" ? "default" : tone} label={children} size="small" sx={{ maxWidth: "16rem" }} title={typeof children === "string" ? children : undefined} variant="outlined" {...props} />
);

const Skeleton: UiKit["Skeleton"] = ({ style }) => <MuiSkeleton aria-hidden="true" style={style} variant="rounded" />;

/** Children that fade in at the kit's motion level (as they are at none). */
function Enter({ children }: { children: ReactNode }) {
  const enter = enterMotion(useMotionLevel(), "item");
  return enter ? <motion.div {...enter}>{children}</motion.div> : <>{children}</>;
}

const EmptyState: UiKit["EmptyState"] = ({ title, description, action }) => (
  <Enter>
    <Paper sx={{ p: 5, textAlign: "center", borderStyle: "dashed" }}>
      <Stack spacing={1.5} sx={{ alignItems: "center" }}>
        <Typography component="h2" sx={{ fontWeight: 700 }} variant="h6">
          {title}
        </Typography>
        {description ? <Typography color="text.secondary">{description}</Typography> : null}
        {action ?? null}
      </Stack>
    </Paper>
  </Enter>
);

const Alert: UiKit["Alert"] = ({ tone, children, ...props }) => (
  <Enter>
    <MuiAlert role={tone === "error" ? "alert" : "status"} severity={tone} variant="outlined" {...props}>
      {children}
    </MuiAlert>
  </Enter>
);

const FilterBar: UiKit["FilterBar"] = ({ label, actions, onSubmit, children }) => (
  <Paper aria-label={label} component="section" sx={{ p: 2 }}>
    <Box component="form" onSubmit={onSubmit} sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 2 }}>
      <Box className="ui-filter-fields" sx={{ alignItems: "flex-end", gap: 2, flex: 1 }}>
        {children}
      </Box>
      <Stack direction="row" spacing={1} sx={{ ml: "auto" }}>
        {actions}
      </Stack>
    </Box>
  </Paper>
);

const Pagination: UiKit["Pagination"] = ({ page, hasNext, label, onPageChange }) => (
  <Stack aria-label={label} component="nav" direction="row" spacing={2} sx={{ alignItems: "center", justifyContent: "flex-end" }}>
    <Button disabled={page <= 1} onClick={() => onPageChange(page - 1)} variant="secondary">
      Previous
    </Button>
    <Typography aria-live="polite" color="text.secondary" component="span" data-pagination-status="" variant="body2">
      Page {page}
    </Typography>
    <Button disabled={!hasNext} onClick={() => onPageChange(page + 1)} variant="secondary">
      Next
    </Button>
  </Stack>
);

const Form: UiKit["Form"] = ({ onSubmit, noValidate, busy, error, actions, children }) => (
  <Paper aria-busy={busy || undefined} component="form" noValidate={noValidate} onSubmit={onSubmit} sx={{ p: 3, maxWidth: 720 }}>
    <Stack spacing={2.5}>
      {error ? (
        <MuiAlert role="alert" severity="error" variant="outlined">
          {error}
        </MuiAlert>
      ) : null}
      <Stack spacing={2}>{children}</Stack>
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
        {actions}
      </Stack>
    </Stack>
  </Paper>
);

/** The fields side by side, each at least 200px wide, then the actions: one row while the width allows. */
const InlineForm: UiKit["InlineForm"] = ({ children, actions }) => (
  <Paper sx={{ p: 2 }}>
    <Stack direction="row" sx={{ alignItems: "flex-end", flexWrap: "wrap", gap: 2 }}>
      {Children.map(children, (field) => (
        <Box sx={{ flex: "1 1 12rem", minWidth: 0, maxWidth: "20rem" }}>{field}</Box>
      ))}
      {actions}
    </Stack>
  </Paper>
);

/** The error under a control, at `#<id>-error`, and the attributes that point the control at it. */
const errorProps = (id: string, error?: string) => (error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {});

const TextField: UiKit["TextField"] = ({ id, label, error, type = "text", inputMode, step, "data-testid": testId, "aria-label": ariaLabel, value, onChange }) => (
  <MuiTextField
    error={error !== undefined}
    fullWidth
    helperText={error}
    id={id}
    label={label}
    onChange={onChange}
    size={THEME.density < 0.9 ? "small" : "medium"}
    slotProps={{
      formHelperText: { id: `${id}-error` },
      htmlInput: { "data-testid": testId, "aria-label": ariaLabel, inputMode, step, ...errorProps(id, error) },
      inputLabel: type === "date" || type === "datetime-local" ? { shrink: true } : undefined,
    }}
    type={type}
    value={value}
  />
);

const TextArea: UiKit["TextArea"] = ({ id, label, error, "data-testid": testId, "aria-label": ariaLabel, value, onChange }) => (
  <MuiTextField
    error={error !== undefined}
    fullWidth
    helperText={error}
    id={id}
    label={label}
    minRows={3}
    multiline
    onChange={onChange}
    slotProps={{ formHelperText: { id: `${id}-error` }, htmlInput: { "data-testid": testId, "aria-label": ariaLabel, ...errorProps(id, error) } }}
    value={value}
  />
);

const Checkbox: UiKit["Checkbox"] = ({ id, label, error, checked, onChange, "data-testid": testId }) => (
  <FormControl error={error !== undefined}>
    <FormControlLabel
      control={<MuiCheckbox checked={checked} id={id} onChange={onChange} slotProps={{ input: { "data-testid": testId, ...errorProps(id, error) } as object }} />}
      label={label}
    />
    {error ? <FormHelperText id={`${id}-error`}>{error}</FormHelperText> : null}
  </FormControl>
);

const SelectField: UiKit["SelectField"] = ({ id, label, error, value, onChange, children, "data-testid": testId, "aria-label": ariaLabel }) => (
  <FormControl error={error !== undefined} fullWidth>
    <InputLabel htmlFor={id} shrink variant="standard">
      {label}
    </InputLabel>
    <NativeSelect inputProps={{ id, "data-testid": testId, "aria-label": ariaLabel, ...errorProps(id, error) } as object} onChange={onChange} value={value}>
      {children}
    </NativeSelect>
    {error ? <FormHelperText id={`${id}-error`}>{error}</FormHelperText> : null}
  </FormControl>
);

const DescriptionList: UiKit["DescriptionList"] = ({ items, ...props }) => (
  <Paper
    component="dl"
    className="ui-dl"
    sx={{ columnGap: 3, rowGap: 1, m: 0, p: 3, "& dt": { color: "text.secondary", fontWeight: 600, minWidth: 0, overflowWrap: "anywhere" }, "& a": { color: "primary.main" } }}
    {...props}
  >
    {items.flatMap((item, i) => [<dt key={`t${i}`}>{item.label}</dt>, <dd key={`d${i}`}>{item.value}</dd>])}
  </Paper>
);

const ConfirmDialog: UiKit["ConfirmDialog"] = ({ open, onOpenChange, onConfirm, title, description, confirmLabel, confirmDisabled, confirmTestId }) => {
  const level = useMotionLevel();
  const theme = useTheme();
  return (
    <Dialog
      fullWidth
      maxWidth="xs"
      aria-describedby={description ? "confirm-description" : undefined}
      aria-labelledby="confirm-title"
      // In the page rather than a portal, so it renders on the server too (the app's component test).
      disablePortal
      onClose={() => onOpenChange(false)}
      open={open}
      // MUI animates the dialog itself; at `none` it appears at once.
      slotProps={{ paper: { role: "alertdialog" } }}
      transitionDuration={level === "none" ? 0 : level === "full" ? 220 : 150}
    >
      <DialogTitle id="confirm-title" sx={{ overflowWrap: "anywhere" }}>
        {title}
      </DialogTitle>
      {description ? (
        <DialogContent>
          <DialogContentText id="confirm-description">{description}</DialogContentText>
        </DialogContent>
      ) : null}
      <DialogActions
        className="ui-dialog-actions"
        sx={{ gap: 1, "& > :not(style) ~ :not(style)": { ml: 0 }, [theme.breakpoints.down("sm")]: { flexDirection: "column", alignItems: "stretch", "& > *": { width: "100%" } } }}
      >
        <Button onClick={() => onOpenChange(false)} variant="secondary">
          Cancel
        </Button>
        <Button data-testid={confirmTestId} disabled={confirmDisabled} onClick={onConfirm} variant="danger">
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export const kit = {
  name: "mui",
  UiProvider,
  Shell,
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
