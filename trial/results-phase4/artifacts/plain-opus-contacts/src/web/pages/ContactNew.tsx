import { useState, type FormEvent } from "react";
import { Button, Card, Form, PageHeader, TextField } from "panel-frame-ui";
import { contactInput, type Contact } from "../../shared/contacts.ts";
import { api } from "../api.ts";
import { navigate } from "../router.tsx";

type Field = "name" | "email" | "phone";
type Values = Record<Field, string>;

export function ContactNew() {
  const [values, setValues] = useState<Values>({ name: "", email: "", phone: "" });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (field: Field) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [field]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = contactInput.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<Field, string>> = {};
      let other: string | null = null;
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "name" || key === "email" || key === "phone") next[key] ??= issue.message;
        else other ??= issue.message;
      }
      setErrors(next);
      setFormError(other);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const created = await api<Contact>("/contacts", { method: "POST", body: JSON.stringify(parsed.data) });
      navigate(`/contacts/${created.id}`);
    } catch (err) {
      setFormError((err as Error).message);
      setSaving(false);
    }
  }

  const field = (name: Field) => ({
    id: `contacts-field-${name}`,
    "data-testid": `contacts-field-${name}`,
    name,
    value: values[name],
    onChange: set(name),
    error: errors[name],
  });

  return (
    <div className="app-stack">
      <PageHeader title="New contact" />
      <Card>
        <Form
          noValidate
          onSubmit={onSubmit}
          busy={saving}
          error={formError ? <span data-testid="contacts-form-error">{formError}</span> : undefined}
          actions={
            <div className="app-actions">
              <Button type="submit" data-testid="contacts-submit" disabled={saving}>
                Create
              </Button>
              <Button variant="secondary" onClick={() => navigate("/contacts")}>
                Cancel
              </Button>
            </div>
          }
        >
          <TextField label="Name" type="text" required {...field("name")} />
          <TextField label="Email" type="email" required {...field("email")} />
          <TextField label="Phone" type="text" hint="Optional" {...field("phone")} />
        </Form>
      </Card>
    </div>
  );
}
