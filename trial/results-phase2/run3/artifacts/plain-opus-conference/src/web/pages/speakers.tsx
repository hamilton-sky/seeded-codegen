import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { speakerCreateSchema } from "../../shared/speakers.ts";
import type { Speaker } from "../../shared/speakers.ts";
import type { Page, Session } from "../../shared/sessions.ts";
import { api, errorMessage, fieldErrors, queryClient } from "../api.ts";
import {
  Busy,
  ConfirmDelete,
  DataTable,
  DetailList,
  ErrorAlert,
  FormCard,
  LinkButton,
  Markdown,
  PageHeader,
  SelectInput,
  TextInput,
} from "../components.tsx";
import { RouterLink, navigate } from "../router.tsx";
import { useSpeakerPageStore } from "../stores.ts";
import { sessionColumns } from "./sessions.tsx";
import { useRooms } from "./rooms.tsx";

export const useSpeakers = () => useQuery({ queryKey: ["speakers"], queryFn: () => api<Speaker[]>("GET", "/speakers") });

export function SpeakersList() {
  const speakers = useSpeakers();
  return (
    <>
      <PageHeader title="Speakers" actions={<LinkButton to="/ui/speakers/new" testId="speakers-new">New</LinkButton>} />
      {speakers.isPending ? (
        <Busy />
      ) : speakers.isError ? (
        <ErrorAlert testId="speakers-alert" message={errorMessage(speakers.error)} />
      ) : speakers.data.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center" }} data-testid="speakers-empty">
          <Typography sx={{ mb: 2 }}>No speakers yet.</Typography>
          <LinkButton to="/ui/speakers/new" variant="outlined">Add a speaker</LinkButton>
        </Paper>
      ) : (
        <DataTable
          path="speakers"
          rows={speakers.data}
          columns={[
            { label: "Full name", render: (s) => <RouterLink to={`/ui/speakers/${s.id}`}>{s.fullName}</RouterLink> },
            { label: "Email", render: (s) => s.email },
            { label: "Bio", render: (s) => s.bio ?? "", clip: true },
            { label: "Website", render: (s) => s.website ?? "", clip: true },
            { label: "Session count", render: (s) => String(s.sessionCount) },
          ]}
        />
      )}
    </>
  );
}

export function SpeakerDetail({ id }: { id: string }) {
  const path = `/speakers/${encodeURIComponent(id)}`;
  const speaker = useQuery({ queryKey: ["speakers", id], queryFn: () => api<Speaker>("GET", path) });
  const mine = useQuery({ queryKey: ["speakers", id, "sessions"], queryFn: () => api<Session[]>("GET", `${path}/sessions`) });
  const all = useQuery({
    queryKey: ["sessions", "all"],
    queryFn: () => api<Page<Session>>("GET", "/sessions?limit=1000"),
  });
  const rooms = useRooms();
  const speakers = useSpeakers();
  const pick = useSpeakerPageStore((s) => s.pick);
  const setPick = useSpeakerPageStore((s) => s.setPick);
  const [confirm, setConfirm] = useState(false);

  const done = () => void queryClient.invalidateQueries();
  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", path),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["speakers", id] });
      done();
      navigate("/ui/speakers");
    },
    onError: () => setConfirm(false),
  });
  const link = useMutation({
    mutationFn: (v: { sessionId: string; add: boolean }) =>
      api<Session>(v.add ? "PUT" : "DELETE", `/sessions/${encodeURIComponent(v.sessionId)}/speakers/${encodeURIComponent(id)}`),
    onSuccess: (s) => {
      queryClient.setQueryData(["sessions", s.id], s);
      setPick("");
      done();
    },
  });

  if (speaker.isPending) return <Busy />;
  if (speaker.isError) return <ErrorAlert testId="speakers-alert" message={errorMessage(speaker.error)} />;
  const s = speaker.data;
  const failure = remove.isError ? remove.error : link.isError ? link.error : null;
  const candidates = (all.data?.items ?? []).filter((x) => x.status !== "cancelled" && !x.speakerIds.includes(s.id));
  return (
    <>
      <PageHeader
        title={s.fullName}
        actions={
          <>
            <LinkButton to={`/ui/speakers/${s.id}/edit`} testId="speakers-edit">Edit</LinkButton>
            <Button variant="outlined" color="error" data-testid="speakers-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      <ErrorAlert testId="speakers-alert" message={failure ? errorMessage(failure) : null} />
      <DetailList
        testId="speakers-detail"
        items={[
          ["Id", s.id],
          ["Full name", s.fullName],
          ["Email", s.email],
          ["Bio", s.bio ? <Markdown text={s.bio} /> : ""],
          [
            "Website",
            s.website ? (
              <Link href={s.website} target="_blank" rel="noopener noreferrer">
                {s.website}
              </Link>
            ) : (
              ""
            ),
          ],
          ["Session count", String(s.sessionCount)],
        ]}
      />
      <Typography variant="h5" component="h2" sx={{ mb: 2 }}>
        Sessions
      </Typography>
      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "flex-end" } }}>
          <Box sx={{ flexGrow: 1 }}>
            <SelectInput
              path="speakers"
              field="addSession"
              label="Add to session"
              value={pick}
              onChange={setPick}
              options={candidates.map((c) => ({ value: c.id, label: `${c.title} (${c.startsAt})` }))}
            />
          </Box>
          <Button
            variant="contained"
            disabled={!pick || link.isPending}
            onClick={() => link.mutate({ sessionId: pick, add: true })}
          >
            Add to session
          </Button>
        </Stack>
      </Paper>
      {mine.isPending ? (
        <Busy rows={2} />
      ) : mine.isError ? (
        <ErrorAlert testId="speakers-alert" message={errorMessage(mine.error)} />
      ) : mine.data.length === 0 ? (
        <Typography color="text.secondary">Not in any session yet.</Typography>
      ) : (
        <DataTable
          path="sessions"
          rows={mine.data}
          columns={sessionColumns(rooms.data ?? [], speakers.data ?? [], false)}
          extra={{
            label: "Remove",
            render: (row) => (
              <Button
                size="small"
                color="error"
                disabled={link.isPending}
                onClick={() => link.mutate({ sessionId: row.id, add: false })}
              >
                Remove
              </Button>
            ),
          }}
        />
      )}
      <ConfirmDelete
        path="speakers"
        open={confirm}
        name={s.fullName}
        busy={remove.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}

export function SpeakerForm({ id }: { id?: string }) {
  const speaker = useQuery({
    queryKey: ["speakers", id],
    queryFn: () => api<Speaker>("GET", `/speakers/${encodeURIComponent(id ?? "")}`),
    enabled: Boolean(id),
  });
  if (id && speaker.isPending) return <Busy />;
  if (id && speaker.isError) return <ErrorAlert testId="speakers-alert" message={errorMessage(speaker.error)} />;
  return <SpeakerFormInner key={id ?? "new"} speaker={id ? speaker.data : undefined} />;
}

function SpeakerFormInner({ speaker }: { speaker?: Speaker }) {
  const [fullName, setFullName] = useState(speaker?.fullName ?? "");
  const [email, setEmail] = useState(speaker?.email ?? "");
  const [bio, setBio] = useState(speaker?.bio ?? "");
  const [website, setWebsite] = useState(speaker?.website ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) =>
      speaker
        ? api<Speaker>("PATCH", `/speakers/${encodeURIComponent(speaker.id)}`, body)
        : api<Speaker>("POST", "/speakers", body),
    onSuccess: (saved) => {
      queryClient.setQueryData(["speakers", saved.id], saved);
      void queryClient.invalidateQueries();
      navigate(`/ui/speakers/${saved.id}`);
    },
  });
  const submit = () => {
    const values = {
      fullName,
      email: email.trim(),
      bio: bio.trim() ? bio : null,
      website: website.trim() ? website.trim() : null,
    };
    const checked = fieldErrors(speakerCreateSchema, values);
    if (checked.errors) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    save.mutate(checked.data);
  };
  return (
    <>
      <PageHeader title={speaker ? `Edit ${speaker.fullName}` : "New speaker"} />
      <Box sx={{ maxWidth: 720 }}>
        <FormCard
          path="speakers"
          submitLabel={speaker ? "Save" : "Create"}
          formError={save.isError ? errorMessage(save.error) : errors._form ?? null}
          busy={save.isPending}
          onSubmit={submit}
          onCancel={() => navigate(speaker ? `/ui/speakers/${speaker.id}` : "/ui/speakers")}
        >
          <TextInput path="speakers" field="fullName" label="Full name" value={fullName} onChange={setFullName} error={errors.fullName} />
          <TextInput path="speakers" field="email" label="Email" type="email" value={email} onChange={setEmail} error={errors.email} />
          <TextInput
            path="speakers"
            field="bio"
            label="Bio"
            multiline
            value={bio}
            onChange={setBio}
            error={errors.bio}
            helper="Markdown, up to 3000 characters"
          />
          {bio.trim() && (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="overline" color="text.secondary">
                Preview
              </Typography>
              <Markdown text={bio} />
            </Paper>
          )}
          <TextInput
            path="speakers"
            field="website"
            label="Website"
            value={website}
            onChange={setWebsite}
            error={errors.website}
            helper="Starts with http:// or https://"
          />
        </FormCard>
      </Box>
    </>
  );
}
