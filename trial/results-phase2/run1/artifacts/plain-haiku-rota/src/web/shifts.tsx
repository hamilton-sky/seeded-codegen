import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation } from "@tanstack/react-query";
import {
  Button,
  ConfirmDialog,
  DescriptionList,
  Form,
  PageHeader,
  SelectField,
  TextField,
} from "panel-frame-ui";
import { shiftTimeError } from "../shared/common.ts";
import { shiftCreate, type Shift } from "../shared/shift.ts";
import type { Signup } from "../shared/signup.ts";
import {
  api,
  refreshAll,
  useSession,
  useShift,
  useShiftSignups,
  useShifts,
  useVolunteers,
} from "./api.ts";
import { Empty, ErrorAlert, fieldErrorsOf, fmtTime, Loading, makeDraft, queryOf, RowTable } from "./common.tsx";

const useShiftFilters = makeDraft({ status: "", from: "", to: "", spots: "" });

export function ShiftList() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const values = useShiftFilters((s) => s.values);
  const setField = useShiftFilters((s) => s.set);
  const load = useShiftFilters((s) => s.load);

  // The applied filters live in the URL; the draft holds what is typed until Apply.
  const applied = {
    status: params.get("status") ?? "",
    "startsAt.gte": params.get("startsAt.gte") ?? "",
    "startsAt.lt": params.get("startsAt.lt") ?? "",
    "spotsLeft.gte": params.get("spotsLeft.gte") ?? "",
  };
  const search = queryOf(applied);
  const q = useShifts(search);

  useEffect(() => {
    load({
      status: applied.status,
      from: applied["startsAt.gte"],
      to: applied["startsAt.lt"],
      spots: applied["spotsLeft.gte"],
    });
    // Re-sync the draft when the applied filters change in the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, load]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setParams(
      queryOf({
        status: values.status,
        "startsAt.gte": values.from,
        "startsAt.lt": values.to,
        "spotsLeft.gte": values.spots,
      }),
    );
  }

  function clear() {
    load({ status: "", from: "", to: "", spots: "" });
    setParams({});
  }

  const rows = q.data ?? [];
  return (
    <>
      <PageHeader
        title="Shifts"
        actions={
          <Button data-testid="shifts-new" onClick={() => navigate("/shifts/new")}>
            New
          </Button>
        }
      />
      <Form
        role="search"
        aria-label="Find shifts"
        data-testid="shifts-filters"
        onSubmit={apply}
        actions={
          <>
            <Button type="submit">Apply</Button>
            <Button type="button" variant="quiet" data-testid="shifts-clear-filters" onClick={clear}>
              Clear
            </Button>
          </>
        }
      >
        <SelectField
          label="Status"
          id="shifts-filter-status"
          data-testid="shifts-filter-status"
          value={values.status}
          onChange={(e) => setField("status", e.target.value)}
        >
          <option value="">Any</option>
          <option value="open">open</option>
          <option value="cancelled">cancelled</option>
        </SelectField>
        <TextField
          label="Starts at from"
          id="shifts-filter-startsAt-min"
          data-testid="shifts-filter-startsAt-min"
          hint="UTC with zone, such as 2031-05-03T00:00:00Z"
          value={values.from}
          onChange={(e) => setField("from", e.target.value)}
        />
        <TextField
          label="Starts at to"
          id="shifts-filter-startsAt-max"
          data-testid="shifts-filter-startsAt-max"
          value={values.to}
          onChange={(e) => setField("to", e.target.value)}
        />
        <TextField
          label="Spots left from"
          id="shifts-filter-spotsLeft-min"
          data-testid="shifts-filter-spotsLeft-min"
          value={values.spots}
          onChange={(e) => setField("spots", e.target.value)}
        />
      </Form>
      <ErrorAlert testid="shifts-alert" message={q.error?.message} />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? null : rows.length === 0 ? (
        <Empty testid="shifts-empty" title="No shifts match">
          Change the filters, or clear them to see every shift.
        </Empty>
      ) : (
        <RowTable
          path="shifts"
          caption="Shifts"
          rows={rows}
          columns={[
            { key: "title", header: "Title", cell: (r) => <Link to={`/shifts/${r.id}`}>{r.title}</Link> },
            { key: "startsAt", header: "Starts at", cell: (r) => fmtTime(r.startsAt) },
            { key: "endsAt", header: "Ends at", cell: (r) => fmtTime(r.endsAt) },
            { key: "cap", header: "Cap", cell: (r) => String(r.cap) },
            { key: "filled", header: "Filled", cell: (r) => String(r.filled) },
            { key: "spotsLeft", header: "Spots left", cell: (r) => String(r.spotsLeft) },
            { key: "status", header: "Status" },
          ]}
        />
      )}
    </>
  );
}

const useShiftDraft = makeDraft({ title: "", startsAt: "", endsAt: "", cap: "" });

export function ShiftForm() {
  const { id = "" } = useParams();
  const editing = id !== "";
  const navigate = useNavigate();
  const existing = useShift(id);
  const values = useShiftDraft((s) => s.values);
  const setField = useShiftDraft((s) => s.set);
  const load = useShiftDraft((s) => s.load);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) load({ title: "", startsAt: "", endsAt: "", cap: "" });
  }, [editing, load]);

  useEffect(() => {
    const s = existing.data;
    if (s) load({ title: s.title, startsAt: s.startsAt, endsAt: s.endsAt, cap: String(s.cap) });
  }, [existing.data, load]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing ? api<Shift>("PATCH", `/shifts/${id}`, body) : api<Shift>("POST", "/shifts", body),
    onSuccess: (row) => {
      void refreshAll();
      navigate(`/shifts/${row.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const body = {
      title: values.title,
      startsAt: values.startsAt.trim(),
      endsAt: values.endsAt.trim(),
      cap: Number(values.cap),
    };
    const parsed = shiftCreate.safeParse(body);
    if (!parsed.success) {
      setFieldErrors(fieldErrorsOf(parsed.error.issues));
      return;
    }
    const timeProblem = shiftTimeError(parsed.data.startsAt, parsed.data.endsAt);
    if (timeProblem) {
      setFieldErrors({ endsAt: timeProblem });
      return;
    }
    setFieldErrors({});
    save.mutate(body);
  }

  if (editing && existing.isPending) return <Loading />;

  return (
    <>
      <PageHeader title={editing ? "Edit shift" : "New shift"} />
      <ErrorAlert testid="shifts-alert" message={existing.error?.message} />
      {existing.isError ? null : (
        <Form
          data-testid="shifts-form"
          busy={save.isPending}
          error={formError ? <span data-testid="shifts-form-error">{formError}</span> : undefined}
          onSubmit={submit}
          actions={
            <Button type="submit" data-testid="shifts-submit">
              {editing ? "Save" : "Create"}
            </Button>
          }
        >
          <TextField
            label="Title"
            id="shifts-field-title"
            data-testid="shifts-field-title"
            value={values.title}
            error={fieldErrors.title}
            onChange={(e) => setField("title", e.target.value)}
          />
          <TextField
            label="Starts at"
            id="shifts-field-startsAt"
            data-testid="shifts-field-startsAt"
            hint="UTC with zone, such as 2031-05-03T09:00:00Z"
            value={values.startsAt}
            error={fieldErrors.startsAt}
            onChange={(e) => setField("startsAt", e.target.value)}
          />
          <TextField
            label="Ends at"
            id="shifts-field-endsAt"
            data-testid="shifts-field-endsAt"
            hint="At most 12 hours after the start"
            value={values.endsAt}
            error={fieldErrors.endsAt}
            onChange={(e) => setField("endsAt", e.target.value)}
          />
          <TextField
            label="Cap"
            id="shifts-field-cap"
            data-testid="shifts-field-cap"
            hint="How many people it takes, 1 to 50"
            value={values.cap}
            error={fieldErrors.cap}
            onChange={(e) => setField("cap", e.target.value)}
          />
        </Form>
      )}
    </>
  );
}

export function ShiftDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const session = useSession();
  const q = useShift(id);
  const signups = useShiftSignups(id);
  const volunteers = useVolunteers();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [picked, setPicked] = useState("");

  const shift: Shift | undefined = q.data;
  const options = (volunteers.data ?? []).filter((v) => session.coordinator || v.userName === session.userId);
  const chosen = options.some((v) => v.id === picked) ? picked : (options[0]?.id ?? "");
  const nameOf = new Map((volunteers.data ?? []).map((v) => [v.id, v.fullName] as const));

  const cancelShift = useMutation({
    mutationFn: () => api<Shift>("POST", `/shifts/${id}/cancel`),
    onSuccess: () => {
      setActionError(null);
      void refreshAll();
    },
    onError: (e) => setActionError(e.message),
  });

  const signUp = useMutation({
    mutationFn: () => api<Signup>("POST", "/signups", { shiftId: id, volunteerId: chosen }),
    onSuccess: () => {
      setActionError(null);
      void refreshAll();
    },
    onError: (e) => setActionError(e.message),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/shifts/${id}`),
    onSuccess: () => {
      void refreshAll();
      navigate("/shifts");
    },
    onError: (e) => {
      setConfirming(false);
      setActionError(e.message);
    },
  });

  return (
    <>
      <PageHeader
        title={shift ? shift.title : "Shift"}
        actions={
          shift ? (
            <>
              <Button variant="secondary" data-testid="shifts-edit" onClick={() => navigate(`/shifts/${id}/edit`)}>
                Edit
              </Button>
              {shift.status === "open" ? (
                <Button
                  variant="secondary"
                  data-testid="shifts-action-cancel"
                  disabled={cancelShift.isPending}
                  onClick={() => cancelShift.mutate()}
                >
                  Cancel shift
                </Button>
              ) : null}
              <Button variant="danger" data-testid="shifts-delete" onClick={() => setConfirming(true)}>
                Delete
              </Button>
            </>
          ) : null
        }
      />
      <ErrorAlert testid="shifts-alert" message={actionError ?? q.error?.message} />
      {q.isPending ? <Loading /> : null}
      {shift ? (
        <>
          <DescriptionList
            data-testid="shifts-detail"
            items={[
              { label: "Id", value: shift.id },
              { label: "Title", value: shift.title },
              { label: "Starts at", value: fmtTime(shift.startsAt) },
              { label: "Ends at", value: fmtTime(shift.endsAt) },
              { label: "Cap", value: String(shift.cap) },
              { label: "Filled", value: String(shift.filled) },
              { label: "Spots left", value: String(shift.spotsLeft) },
              { label: "Status", value: shift.status },
            ]}
          />
          {shift.status === "open" ? (
            <Form
              data-testid="shifts-signup-form"
              aria-label="Sign up for this shift"
              onSubmit={(e) => {
                e.preventDefault();
                if (chosen) signUp.mutate();
              }}
              actions={
                <Button type="submit" data-testid="shifts-signup" disabled={!chosen || signUp.isPending || shift.spotsLeft === 0}>
                  Sign up
                </Button>
              }
            >
              <SelectField
                label="Volunteer"
                id="shifts-signup-volunteer"
                data-testid="shifts-signup-volunteer"
                value={chosen}
                onChange={(e) => setPicked(e.target.value)}
              >
                {options.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.fullName}
                  </option>
                ))}
              </SelectField>
            </Form>
          ) : null}
          <h2>Sign-ups</h2>
          {signups.data && signups.data.length === 0 ? (
            <Empty testid="signups-empty" title="No sign-ups yet" />
          ) : signups.data ? (
            <RowTable
              path="signups"
              caption="Sign-ups"
              rows={signups.data}
              columns={[
                {
                  key: "volunteerId",
                  header: "Volunteer",
                  cell: (r) => <Link to={`/signups/${r.id}`}>{nameOf.get(r.volunteerId) ?? r.volunteerId}</Link>,
                },
                { key: "status", header: "Status" },
                { key: "signedUpBy", header: "Signed up by" },
              ]}
            />
          ) : null}
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title="Delete this shift?"
            description="A shift with sign-ups can't be deleted; cancel it instead."
            confirmLabel="Delete"
            confirmVariant="danger"
            onConfirm={() => remove.mutate()}
            confirmButtonProps={{ "data-testid": "shifts-confirm-delete" }}
          />
        </>
      ) : null}
    </>
  );
}
