import Link from "next/link";
import { cloneElement, isValidElement, useId, type AriaRole, type ButtonHTMLAttributes, type ComponentProps, type HTMLAttributes,
  type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TableHTMLAttributes } from "react";
import { useLanguage } from "../language-provider";
import styles from "./ui.module.css";

/**
 * Gemensamma komponenter för arbetsytan, speakersidan och de publika sidorna (ADR-0170 beslut 2).
 * Få och konsekventa: en knapphierarki, fält, tabell, verktygsrad, besked, tomt läge och avsnitt.
 */

const join = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger" | "selected";

const variantClass = (variant: ButtonVariant | undefined) => join(variant === "primary" && styles.primary,
  variant === "secondary" && `secondary ${styles.secondary}`, variant === "quiet" && styles.quiet, variant === "danger" && styles.danger,
  variant === "selected" && styles.selected);

/**
 * Knappar (docs/form.md, steg F3). Utan `variant` en linjeknapp (vit med kant). `primary` är vyns lila huvudknapp (en per vy),
 * `quiet` en tyst textknapp, `danger` «Ta bort» med röd kant och text, och `selected` det valda läget i en grupp av lägen
 * (lila kant och text, aldrig en lila yta). `secondary` är samma som förvalet och finns kvar för de knappar som anger den.
 */
export function Button({ variant, className, type = "button", ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant | undefined }) {
  return <button type={type} className={join(styles.button, variantClass(variant), className)} {...props} />;
}

/** En länk med knappens form (steg F3): linjeknapp som förval, `primary` för vyns huvudhandling. */
export function LinkButton({ variant, className, ...props }: ComponentProps<typeof Link> & { variant?: "primary" | undefined }) {
  return <Link className={join(styles.linkButton, variant === "primary" && styles.primary, className)} {...props} />;
}

/**
 * Ett fält med etikett, valfri hjälptext och valfritt fel (PLAN.md steg 24). Barnet är själva kontrollen; hjälptexten och
 * felet ingår inte i namnet men kopplas med `aria-describedby`, och kontrollen får `aria-invalid` när det finns ett fel.
 * Formulären använder `noValidate` och visar sina egna svenska fel här i stället för webbläsarens.
 */
export function Field({ label, help, error, children, className }: { label: ReactNode; help?: ReactNode; error?: string | undefined;
  children: ReactNode; className?: string | undefined }) {
  const id = useId();
  const described = [error ? `${id}-error` : "", help ? `${id}-help` : ""].filter(Boolean).join(" ");
  const control = isValidElement<{ "aria-invalid"?: boolean | undefined; "aria-describedby"?: string | undefined }>(children) && described
    ? cloneElement(children, { "aria-invalid": error ? true : undefined,
      "aria-describedby": [children.props["aria-describedby"], described].filter(Boolean).join(" ") })
    : children;
  // Samma struktur med och utan fel, så att kontrollen inte byts ut (och tappar det man skrivit) när ett fel visas eller försvinner.
  return <div className={join(styles.fieldWithHelp, className)}>
    <label className={styles.field}><span>{label}</span>{control}</label>
    {error && <span className={styles.fieldError} id={`${id}-error`}><span aria-hidden="true">✗ </span>{error}</span>}
    {help && <span className={styles.fieldHelp} id={`${id}-help`}>{help}</span>}
  </div>;
}

/**
 * Datum som ÅÅÅÅ-MM-DD i alla webbläsare (PLAN.md steg 24). Webbläsarens datumfält visar webbläsarens språk (till exempel
 * mm/dd/yyyy), så datum skrivs som text och kontrolleras av formuläret.
 */
export function DateInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const placeholder = useLanguage() === "en" ? "YYYY-MM-DD" : "ÅÅÅÅ-MM-DD";
  return <input type="text" inputMode="numeric" autoComplete="off" spellCheck={false} placeholder={placeholder} maxLength={10} {...props} />;
}

/** Flyttar fokus till formulärets första fält med fel, efter att felen har ritats ut. */
export function focusFirstError(form: HTMLFormElement | null | undefined) {
  requestAnimationFrame(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}

/**
 * Fokus till ett fält i formuläret så snart det går att fokusera: efter ett sparande är fälten inaktiva tills
 * listan är omladdad, så försöket görs om en bildruta i taget (högst ungefär en sekund).
 */
export function focusWhenEnabled(form: { current: HTMLFormElement | null }, selector: string, frames = 60) {
  requestAnimationFrame(() => {
    const field = form.current?.querySelector<HTMLInputElement>(selector);
    if (field && !field.disabled) field.focus();
    else if (frames > 0) focusWhenEnabled(form, selector, frames - 1);
  });
}

/** Val i en lista, med etikett (används av klubbarkivet, ADR-0194). */
export function Select({ label, help, error, children, className, ...props }: SelectHTMLAttributes<HTMLSelectElement> &
  { label: ReactNode; help?: ReactNode; error?: string | undefined }) {
  return <Field label={label} help={help} error={error} className={className}><select {...props}>{children}</select></Field>;
}

/** Ett avsnitt med rubrik, kort hjälptext och åtgärder. Avsnitt skiljs åt med luft och en linje. */
export function Section({ title, help, actions, children, id, label, headingLevel = 2, number, lead = false, eyebrow }: {
  title?: ReactNode; help?: ReactNode; actions?: ReactNode; children?: ReactNode; id?: string | undefined; label?: string | undefined;
  headingLevel?: 2 | 3;
  /** Stegets nummer när delen har flera steg i ordning (PLAN.md steg 24). Bara visuellt; rubrikens namn är titeln. */
  number?: number | undefined;
  /**
   * Steg F7: sidans första avsnitt som sidans huvud (arbetsytans steg, skisserna C01–C04): rubriken i sidans storlek, valfri
   * etikett över («Steg 1 av 7») och åtgärderna till höger; ingen linje under på datorn.
   */
  lead?: boolean | undefined;
  eyebrow?: ReactNode;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const headingId = id ? `${id}-title` : undefined;
  return <section className={join(styles.section, lead && styles.lead)} aria-labelledby={title ? headingId : undefined}
    aria-label={title ? undefined : label} id={id}>
    {(title || actions) && <div className={styles.sectionHead}>
      <div>{title && <div className={styles.sectionTitle}>
        {number !== undefined && <span className={styles.stepNumber} aria-hidden="true">{number}</span>}
        <Heading id={headingId}>{title}</Heading>{lead && eyebrow && <span className={styles.eyebrow}>{eyebrow}</span>}</div>}
        {help && <p className={styles.sectionHelp}>{help}</p>}</div>
      {actions && <div className={styles.toolbarEnd}>{actions}</div>}
    </div>}
    {children}
  </section>;
}

export type Tone = "info" | "ok" | "attention" | "error";
const symbols: Record<Tone, string> = { info: "i", ok: "✓", attention: "!", error: "✗" };

/** Ett besked: symbol och ord, färgen förstärker bara. `role` styr hur skärmläsare får beskedet (`null` stänger av live-regionen). */
export function Notice({ tone = "info", children, role, className, ...props }: Omit<HTMLAttributes<HTMLDivElement>, "role" | "children"> &
  { tone?: Tone | undefined; children: ReactNode; role?: AriaRole | null | undefined }) {
  const effectiveRole = role === undefined
    ? (tone === "error" ? "alert" : tone === "ok" || tone === "attention" ? "status" : undefined)
    : role ?? undefined;
  return <div {...props} className={join(styles.notice, className)} data-tone={tone} role={effectiveRole}>
    <span aria-hidden="true">{symbols[tone]}</span><div>{children}</div>
  </div>;
}

/** Tomt läge: säger vad som saknas och vad man gör härnäst, med en primär åtgärd när det finns en. */
export function EmptyState({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return <div className={styles.empty}><strong>{title}</strong>{children && <p>{children}</p>}
    {action && <div className={styles.emptyAction}>{action}</div>}</div>;
}

/** Tät tabell med rubriker som följer med vid rullning. */
/** `scroll`: tabellen rullar i sin ruta i alla bredder (många spalter bredvid en avsnittsmeny, t.ex. superadmin); annars under 1100 px. */
export function Table({ children, className, scroll, ...props }: TableHTMLAttributes<HTMLTableElement> & { scroll?: boolean | undefined }) {
  return <div className={join(styles.tableWrap, scroll ? styles.tableScroll : undefined)}><table className={join(styles.table, className)}
    {...props}>{children}</table></div>;
}

/** Klass för högerställda siffror i tabeller. */
export const numeric = styles.num;

/**
 * Ett avsnitt som fälls ut (`<details>`): rubriken i `<summary>`, innehållet under. `open` och `onToggle` för de som styr
 * läget själva; `className` ger vyns eget utseende.
 */
export function Disclosure({ summary, summaryClassName, className, open, onToggle, children }: { summary: ReactNode;
  summaryClassName?: string | undefined; className?: string | undefined; open?: boolean | undefined;
  onToggle?: ((open: boolean) => void) | undefined; children?: ReactNode }) {
  return <details className={className} open={open} onToggle={onToggle && (event => onToggle(event.currentTarget.open))}>
    <summary className={summaryClassName}>{summary}</summary>
    {children}
  </details>;
}

/**
 * En kort, dämpad hjälprad (översynen 2026-11-17, C4): det som annars bara stod i `title`, synligt också på pekskärm – t.ex.
 * varför en knapp är avstängd. `id` för `aria-describedby` från knappen.
 */
export function Hint({ children, id, className }: { children: ReactNode; id?: string | undefined; className?: string | undefined }) {
  return <span className={join(styles.hint, className)} id={id}>{children}</span>;
}

export { ConfirmDialog, CopyButton, copyText, Dialog, Explain, PromptDialog } from "./interactive";
export { DateTile, ListHeading, ListRow, RowBadge, RowList, Thumb } from "./list-row";
export { FileInput } from "./file-input";
export { RowMenu } from "./row-menu";
export type { RowMenuItem } from "./row-menu";
export { ActionRow, BackLink, Chip, Facts, LinkTabs, LiveBadge, NowBadge, SearchField, SectionHeading, SectionMenu, SectionPage, Status, StepRing, Tabs, WorkHead, nextTab, panelId, shownFacts,
  tabId } from "./parts";
export type { Fact, LinkTabItem, SectionMenuItem, SectionPageItem, StatusTone, StepState, TabItem } from "./parts";
