import { useState, type FormEvent } from "react";
import { Button, Form, PageHeader, TextField } from "panel-frame-ui";
import { contactInputSchema, type Contact } from "../../shared/contacts.ts";
import { api } from "../api.ts";
import { Link, navigate } from "../router.tsx";

type Field = "name" | "email" | "phone";
type Values = Record<Field, string>;

export function ContactNew() {
  const [values, setValues] = useState<Values>({ name: "", email: "", phone: "" });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set(field: Field, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = contactInputSchema.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<Field, string>> = {};
      const other: string[] = [];
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "name" || key === "email" || key === "phone") next[key] ??= issue.message;
        else other.push(issue.message);
      }
      setErrors(next);
      if (other.length) setFormError(other.join("; "));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const created = await api<Contact>("/contacts", { method: "POST", body: JSON.stringify(parsed.data) });
      navigate(`/ui/contacts/${created.id}`);
    } catch (error) {
      setFormError((error as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="app-stack">
      <PageHeader title="New contact" />
      <Form
        noValidate
        onSubmit={submit}
        busy={saving}
        error={formError ? <span data-testid="contacts-form-error">{formError}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid="contacts-submit" disabled={saving}>
              Create
            </Button>
            <Link className="pf-button pf-button-secondary" href="/ui/contacts">
              Cancel
            </Link>
          </>
        }
      >
        <TextField
          id="contacts-field-name"
          data-testid="contacts-field-name"
          label="Name"
          name="name"
          type="text"
          value={values.name}
          error={errors.name}
          onChange={(event) => set("name", event.target.value)}
        />
        <TextField
          id="contacts-field-email"
          data-testid="contacts-field-email"
          label="Email"
          name="email"
          type="email"
          value={values.email}
          error={errors.email}
          onChange={(event) => set("email", event.target.value)}
        />
        <TextField
          id="contacts-field-phone"
          data-testid="contacts-field-phone"
          label="Phone"
          name="phone"
          type="text"
          value={values.phone}
          error={errors.phone}
          onChange={(event) => set("phone", event.target.value)}
        />
      </Form>
    </div>
  );
}
