"use client";

import { Plus, Trash } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { FormAlert, FormField } from "@/components/auth/form-field";
import { SwitchRow } from "@/components/editor/design/fields";
import { ChatIntro } from "@/components/profile/message-button";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveMessagingAction } from "@/features/messaging/actions";
import { introOf, MAX_FAQS, MAX_WELCOME, messagingSchema, type MessagingSettings } from "@/features/messaging/settings";

const fieldId = (path: string) => `messaging-${path.replaceAll(".", "-")}`;

function Area({ path, label, hint, max, value, error, onChange }: { path: string; label: string; hint: string; max: number; value: string; error?: string; onChange: (v: string) => void }) {
  const id = fieldId(path);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} rows={3} maxLength={max} value={value} aria-invalid={error ? true : undefined} aria-describedby={`${id}-hint`} onChange={(e) => onChange(e.target.value)} />
      <p id={`${id}-hint`} className={`text-xs ${error ? "text-cl-danger" : "text-cl-ink-2"}`}>
        {error ?? `${hint} ${value.length}/${max}`}
      </p>
    </div>
  );
}

/** Messages on one page: on or off, the button at the top, the welcome message and the questions, beside what visitors see. */
export function MessagingForm({ profileId, saved, name, image }: { profileId: string; saved: MessagingSettings; name: string; image?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [pending, startTransition] = useTransition();
  /** `path`: the field that changed, whose error no longer applies. */
  const set = (patch: Partial<MessagingSettings>, path?: string) => {
    setStatus("");
    if (path) setErrors((e) => ({ ...e, [path]: [] }));
    setValue((v) => ({ ...v, ...patch }));
  };
  const setFaq = (index: number, key: "question" | "answer", text: string) => set({ faqs: value.faqs.map((f, i) => (i === index ? { ...f, [key]: text } : f)) }, `faqs.${index}.${key}`);
  const fail = (fields: Record<string, string[]>) => {
    setErrors(fields);
    // Focus the first field with an error, so its message is read.
    const first = Object.keys(fields)[0];
    if (first) document.getElementById(fieldId(first))?.focus();
  };

  function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus("");
    // Unfinished questions hidden by the switch have no field to show an error on.
    const settings = value.showFaqs ? value : { ...value, faqs: value.faqs.filter((f) => f.question.trim() && f.answer.trim()) };
    const parsed = messagingSchema.safeParse(settings);
    if (!parsed.success) {
      const next: Record<string, string[]> = {};
      for (const i of parsed.error.issues) (next[i.path.join(".")] ??= []).push(i.message);
      return fail(next);
    }
    fail({});
    startTransition(async () => {
      const res = await saveMessagingAction({ profileId, settings }).catch(() => null);
      if (!res?.ok) return setError(res?.error ?? "Couldn't reach the server. Check your connection and try again.");
      setValue(res.data);
      setStatus("Saved. Your page uses this now.");
      router.refresh();
    });
  }

  const section = "grid gap-4 rounded-cl-lg border border-cl-line bg-cl-surface p-4 sm:p-5";
  const intro = introOf(value);
  return (
    <form onSubmit={save} noValidate className="grid items-start gap-6 ed-md:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid gap-4">
        <div className={section}>
          <SwitchRow id="messaging-enabled" label="Messages" hint="Visitors can write to you, and you answer here. Turning it off keeps your conversations." checked={value.enabled} onChange={(enabled) => set({ enabled })} />
          {value.enabled && (
            <SwitchRow
              id="messaging-button"
              label="Message button"
              hint="At the top right of your page. Without it, visitors write from the Message blocks you add."
              checked={value.button}
              onChange={(button) => set({ button })}
            />
          )}
        </div>
        <div className={section}>
          <SwitchRow id="messaging-show-welcome" label="Welcome message" hint="The first thing visitors read when they start to write." checked={value.showWelcome} onChange={(showWelcome) => set({ showWelcome })} />
          {value.showWelcome && (
            <Area path="welcome" label="Your welcome message" hint="Leave it empty to show none." max={MAX_WELCOME} value={value.welcome} error={errors.welcome?.[0]} onChange={(welcome) => set({ welcome }, "welcome")} />
          )}
        </div>
        <div className={section}>
          <SwitchRow id="messaging-show-faqs" label="Frequent questions" hint={`Up to ${MAX_FAQS}, answered before anyone has to write.`} checked={value.showFaqs} onChange={(showFaqs) => set({ showFaqs })} />
          {value.showFaqs && (
            <>
              {value.faqs.map((f, i) => (
                <fieldset key={i} className="grid gap-3 border-t border-cl-line pt-4">
                  <legend className="sr-only">Question {i + 1}</legend>
                  <FormField
                    id={fieldId(`faqs.${i}.question`)}
                    label={`Question ${i + 1}`}
                    maxLength={100}
                    value={f.question}
                    error={errors[`faqs.${i}.question`]?.[0]}
                    onChange={(e) => setFaq(i, "question", e.target.value)}
                  />
                  <Area path={`faqs.${i}.answer`} label="Answer" hint="Shown when the question is opened." max={500} value={f.answer} error={errors[`faqs.${i}.answer`]?.[0]} onChange={(answer) => setFaq(i, "answer", answer)} />
                  <Button type="button" variant="ghost" className="min-h-11 w-fit rounded-full ed-lg:min-h-9" aria-label={`Remove question ${i + 1}`} onClick={() => { setErrors({}); set({ faqs: value.faqs.filter((_, x) => x !== i) }); }}>
                    <Trash aria-hidden="true" /> Remove
                  </Button>
                </fieldset>
              ))}
              {value.faqs.length < MAX_FAQS && (
                <Button type="button" variant="outline" className="min-h-11 w-fit rounded-full ed-lg:min-h-9" onClick={() => set({ faqs: [...value.faqs, { question: "", answer: "" }] })}>
                  <Plus aria-hidden="true" /> Add a question
                </Button>
              )}
            </>
          )}
        </div>
        <FormAlert message={error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" className="min-h-11 rounded-full px-6" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
          <p role="status" className="text-sm text-cl-ink-2">
            {status}
          </p>
        </div>
      </div>
      <section aria-label="What visitors see" className="grid gap-3 ed-md:sticky ed-md:top-6">
        <h2 className="text-sm text-cl-ink-2">What visitors see</h2>
        <div className="grid min-h-72 content-between gap-6 rounded-3xl border border-cl-line bg-white p-5 text-zinc-900" data-testid="messaging-preview">
          <div className="grid gap-4">
            <p className="text-center text-base font-semibold">Message {name}</p>
            <ChatIntro image={image} intro={intro} />
          </div>
          <p aria-hidden="true" className="rounded-xl border border-zinc-500 px-4 py-3 text-sm text-zinc-600">
            Your message
          </p>
        </div>
      </section>
    </form>
  );
}
