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
  Typography,
} from "@mui/material";
import { Children, createContext, useContext, useMemo, type ReactNode } from "react";
import "./theme.css";
import type { ColorMode, TableProps, ThemeColors, UiKit } from "./contract.ts";
import { useColorMode } from "./mode.ts";
import { enterMotion, motion, MotionLevelProvider, MotionPage, useMotionLevel } from "./motion.tsx";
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
const navLinkClass = "mui-nav-link";

const Shell: UiKit["Shell"] = ({ brand, navigation, toolbar, children }) => (
  <Box sx={{ display: "flex", minHeight: "100vh" }}>
    <AppBar color="inherit" elevation={0} position="fixed" sx={{ zIndex: (t) => t.zIndex.drawer + 1, borderBottom: 1, borderColor: "divider" }}>
      <Toolbar sx={{ gap: 2 }}>
        <Typography component="div" sx={{ flexGrow: 1, fontWeight: 700 }} variant="h6">
          {brand}
        </Typography>
        {/* The toolbar holds controls (a sign-in form, the theme), not panels: no card around them and one row,
            so the fixed bar keeps its height and the 64px spacers below it stay right. */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 2,
            "& .MuiPaper-root": { p: 0, bgcolor: "transparent", boxShadow: "none", border: 0, backgroundImage: "none" },
            "& .MuiStack-root": { flexWrap: "nowrap", alignItems: "center" },
          }}
        >
          {toolbar}
        </Box>
      </Toolbar>
    </AppBar>
    <Drawer
      sx={{
        width: DRAWER,
        flexShrink: 0,
        "& .MuiDrawer-paper": { width: DRAWER, boxSizing: "border-box" },
        [`& .${navLinkClass}`]: { display: "block", px: 2, py: 1, mx: 1, borderRadius: 1, color: "text.secondary", textDecoration: "none", fontWeight: 500 },
        [`& .${navLinkClass}:hover`]: { bgcolor: "action.hover", color: "text.primary" },
        [`& .${navLinkClass}[aria-current="page"]`]: { bgcolor: "action.selected", color: "primary.main" },
      }}
      variant="permanent"
    >
      <Toolbar />
      <Box aria-label="Main" component="nav" sx={{ display: "flex", flexDirection: "column", gap: 0.5, py: 2 }}>
        {navigation}
      </Box>
    </Drawer>
    <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: 3 }}>
      <Toolbar />
      {children}
    </Box>
  </Box>
);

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
  <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1.5, justifyContent: "space-between" }}>
    <Typography component="h1" sx={{ fontWeight: 700 }} variant="h4">
      {title}
    </Typography>
    {actions ? (
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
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
    <TableContainer component={Paper} {...props}>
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
                <TableCell align={align(c.align)} key={c.key} sx={{ "& a": { color: "primary.main" } }}>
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
  <Chip color={tone === "danger" ? "error" : tone === "neutral" ? "default" : tone} label={children} size="small" variant="outlined" {...props} />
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
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 2, flex: 1, "& > *": { minWidth: 200 } }}>{children}</Box>
      <Stack direction="row" spacing={1}>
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
        <Box sx={{ minWidth: 200 }}>{field}</Box>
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
      inputLabel: type === "date" ? { shrink: true } : undefined,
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
    sx={{ display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 3, rowGap: 1, m: 0, p: 3, "& dt": { color: "text.secondary", fontWeight: 600 }, "& dd": { m: 0 }, "& a": { color: "primary.main" } }}
    {...props}
  >
    {items.flatMap((item, i) => [<dt key={`t${i}`}>{item.label}</dt>, <dd key={`d${i}`}>{item.value}</dd>])}
  </Paper>
);

const ConfirmDialog: UiKit["ConfirmDialog"] = ({ open, onOpenChange, onConfirm, title, description, confirmLabel, confirmDisabled, confirmTestId }) => {
  const level = useMotionLevel();
  return (
    <Dialog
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
      <DialogTitle id="confirm-title">{title}</DialogTitle>
      {description ? (
        <DialogContent>
          <DialogContentText id="confirm-description">{description}</DialogContentText>
        </DialogContent>
      ) : null}
      <DialogActions>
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
  navLinkClass,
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
  navLinkClass,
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
