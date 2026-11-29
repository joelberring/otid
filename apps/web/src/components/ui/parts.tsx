"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, InputHTMLAttributes, KeyboardEvent, ReactNode } from "react";
import { ScrollRow } from "./scroll-row";
import styles from "./parts.module.css";

/**
 * Steg F3 (docs/form.md, «Byggdelar»): de gemensamma delarna som sidorna i F4–F8 bygger med. Definitionsrutan, avsnittsrubriken,
 * flikar och avsnittsmeny, märken och status, stegens ring och märken för egna ord. Inga färger eller mått på sidorna själva.
 */

const join = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

export type Fact = { label: ReactNode; value: ReactNode; key?: string | undefined };

/** Fakta utan värde visas inte (tomma rutor döljs, docs/form.md «Text»). */
export function shownFacts(items: readonly Fact[]): Fact[] {
  return items.filter(item => item.value !== null && item.value !== undefined && item.value !== false && item.value !== "");
}

/**
 * Definitionsrutan: fakta i rutnät med bläckram 1,5 px och 1 px mellan rutorna, etiketten i versaler över värdet. En (steg F7: rader under
 * varandra, Publicerads adress och kod), två, tre eller fyra
 * spalter (tre för en rad med tre fakta, steg F6); tre och fyra blir två när behållaren är smal (container query). En per sida, aldrig i en lista.
 */
export function Facts({ items, columns = 2, label, className, testId }: { items: readonly Fact[]; columns?: 1 | 2 | 3 | 4;
  label?: string | undefined; className?: string | undefined; testId?: string | undefined }) {
  const shown = shownFacts(items);
  if (shown.length === 0) return null;
  return <div className={join(styles.factsWrap, className)}>
    <dl className={styles.facts} data-columns={columns} aria-label={label} data-testid={testId}>
      {shown.map((item, index) => <div key={item.key ?? index} className={styles.fact}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
    </dl>
  </div>;
}

/**
 * Avsnittsrubrik: rubriken (22 px, telefonen 18 px) med bläcklinje 1,5 px under och valfri länk eller åtgärd till höger, t.ex.
 * «Alla träningar och tävlingar →».
 */
export function SectionHeading({ title, id, level = 2, link, action, className }: { title: ReactNode; id?: string | undefined;
  level?: 2 | 3; link?: { href: string; label: ReactNode } | undefined; action?: ReactNode; className?: string | undefined }) {
  const Heading = level === 2 ? "h2" : "h3";
  return <div className={join(styles.sectionHeading, className)}>
    <Heading id={id}>{title}</Heading>
    {link && <Link className={styles.sectionLink} href={link.href}>{link.label}<span aria-hidden="true"> →</span></Link>}
    {action}
  </div>;
}

export type TabItem<T extends string> = { id: T; label: ReactNode };

/** Piltangenterna, Home och End i en flikrad: vilken flik som väljs (samma ordning som raden; runt i kanterna). */
export function nextTab<T extends string>(ids: readonly T[], current: T, key: string): T | undefined {
  const index = ids.indexOf(current);
  if (index < 0 || ids.length === 0) return undefined;
  if (key === "ArrowRight") return ids[(index + 1) % ids.length];
  if (key === "ArrowLeft") return ids[(index - 1 + ids.length) % ids.length];
  if (key === "Home") return ids[0];
  if (key === "End") return ids[ids.length - 1];
  return undefined;
}

/**
 * Flikar i en sida (klubbsidan m.fl.): Semi Condensed 17 px, den aktiva med 3 px lila linje under. Raden rullar i sidled med
 * `ScrollRow` när flikarna inte ryms. Panelen ritar sidan själv med `role="tabpanel"` och `id={panelId(id)}`.
 */
export function Tabs<T extends string>({ tabs, active, onChange, label, idPrefix = "", className }: { tabs: readonly TabItem<T>[]; active: T;
  onChange: (id: T) => void; label: string; idPrefix?: string | undefined; className?: string | undefined }) {
  const ids = tabs.map(tab => tab.id);
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextTab(ids, active, event.key);
    if (!next) return;
    event.preventDefault();
    onChange(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`#${CSS.escape(tabId(next, idPrefix))}`)?.focus();
  };
  return <div className={join(styles.tabsWrap, className)}>
    <ScrollRow rowClassName={styles.tabs} role="tablist" aria-label={label} active={active} onKeyDown={keyDown}>
      {tabs.map(tab => <button key={tab.id} type="button" role="tab" className={styles.tab} id={tabId(tab.id, idPrefix)}
        aria-selected={tab.id === active} aria-controls={panelId(tab.id, idPrefix)} tabIndex={tab.id === active ? 0 : -1}
        onClick={() => onChange(tab.id)}>{tab.label}</button>)}
    </ScrollRow>
  </div>;
}

export type LinkTabItem = { id: string; label: ReactNode; href: string };

/**
 * Steg F6: flikar som är egna sidor (de publika listornas Resultat, Sträcktider, Live och Startlista). Samma utseende som `Tabs`, men
 * länkar i en `nav`; den aktiva har `aria-current="page"`. Raden rullar i sidled i sig själv när flikarna inte ryms.
 */
export function LinkTabs({ tabs, active, label, className }: { tabs: readonly LinkTabItem[]; active: string; label: string;
  className?: string | undefined }) {
  return <nav className={join(styles.tabsWrap, className)} aria-label={label}>
    <div className={styles.tabs}>
      {tabs.map(tab => <Link key={tab.id} href={tab.href} className={styles.tab} aria-current={tab.id === active ? "page" : undefined}>
        {tab.label}</Link>)}
    </div>
  </nav>;
}

/** Flikens och panelens id (`tab-<id>` och `panel-<id>`, med valfritt prefix). */
export const tabId = (id: string, prefix = "") => `${prefix}tab-${id}`;
export const panelId = (id: string, prefix = "") => `${prefix}panel-${id}`;

export type SectionMenuItem = { id: string; label: ReactNode; href?: string | undefined };

/**
 * Avsnittsmeny för långa sidor (Mitt konto, kartprojektet): på datorn en lodrät lista till vänster i innehållet med 3 px linje i
 * vänsterkanten, lila för avsnittet man står i; i telefonen en lista med rader och «›» att gå in i.
 */
export function SectionMenu({ items, active, onChoose, label, className }: { items: readonly SectionMenuItem[]; active?: string | undefined;
  onChoose?: ((id: string) => void) | undefined; label: string; className?: string | undefined }) {
  return <nav className={join(styles.sectionMenu, className)} aria-label={label}>
    <ul>{items.map(item => {
      const current = item.id === active ? "location" as const : undefined;
      return <li key={item.id}>{item.href
        ? <Link href={item.href} aria-current={current} onClick={() => onChoose?.(item.id)}>{item.label}</Link>
        : <button type="button" aria-current={current} onClick={() => onChoose?.(item.id)}>{item.label}</button>}</li>;
    })}</ul>
  </nav>;
}

/** «I dag 18.00» och «Pågår»: ett gult märke med ordet (aldrig bara färgen). */
export function NowBadge({ children, className }: { children: ReactNode; className?: string | undefined }) {
  return <span className={join(styles.badge, styles.now, className)}>{children}</span>;
}

/** «● Live» och «uppdaterad 19.42»: ett blått märke med pricken och ordet. */
export function LiveBadge({ children, className }: { children: ReactNode; className?: string | undefined }) {
  return <span className={join(styles.badge, styles.live, className)}><span aria-hidden="true">● </span>{children}</span>;
}

export type StatusTone = "ok" | "error" | "attention" | "neutral";
const STATUS_MARK: Record<StatusTone, string> = { ok: "✓", error: "✕", attention: "▲", neutral: "" };

/** Status med tecken och ord: ✓ Godkänd, ✕ Felstämplad, ▲ Karta saknas; ett neutralt läge («Ej start») dämpat utan tecken. */
export function Status({ tone, children, className, testId }: { tone: StatusTone; children: ReactNode; className?: string | undefined;
  testId?: string | undefined }) {
  return <span className={join(styles.status, className)} data-tone={tone} data-testid={testId}>
    {STATUS_MARK[tone] && <span aria-hidden="true">{STATUS_MARK[tone]} </span>}{children}
  </span>;
}

export type StepState = "done" | "now" | "todo";

/** Banans ring för ett steg: klar är fylld lila, nu en kraftig lila ring, kvar en tunn grå ring. Dekor; steget står i text. */
export function StepRing({ state, className }: { state: StepState; className?: string | undefined }) {
  return <span className={join(styles.ring, className)} data-state={state} aria-hidden="true" />;
}

/** Ett märke för ett eget ord (filter i listor). Valt: lila kant och text. */
export function Chip({ pressed, className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { pressed: boolean }) {
  return <button type={type} className={join(styles.chip, className)} aria-pressed={pressed} {...props} />;
}

/** Sökfältet överst i en lista: etiketten finns för skärmläsare, platshållaren säger vad man söker bland. */
export function SearchField({ label, className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: string }) {
  return <label className={join(styles.search, className)}>
    <span className="visually-hidden">{label}</span>
    <input type="search" autoComplete="off" {...props} />
  </label>;
}

/**
 * Steg F4: en rad i ett avsnitt (kartprojektets Exportera, kontots avsnitt): namnet, högst en rad förklaring och åtgärden till
 * höger (en linjeknapp eller en textlänk). Linje under, ingen ruta. Det som hör till raden (en kryssruta, ett formulär) står under.
 */
export function ActionRow({ title, help, action, children, testId, className }: { title: ReactNode; help?: ReactNode; action?: ReactNode;
  children?: ReactNode; testId?: string | undefined; className?: string | undefined }) {
  return <div className={join(styles.actionRow, className)} data-testid={testId}>
    <div className={styles.actionRowHead}>
      <div className={styles.actionRowText}><h3>{title}</h3>{help && <p>{help}</p>}</div>
      {action && <div className={styles.actionRowAction}>{action}</div>}
    </div>
    {children}
  </div>;
}

export type SectionPageItem = { id: string; label: string; help?: ReactNode };

/**
 * Steg F4: en sida med avsnittsmeny (kartprojektet, Mitt konto). Valt avsnitt står i adressen (`?avsnitt=…`), så att bakåt och
 * länkar fungerar. Datorn: menyn till vänster och ett avsnitt i taget (utan val det första). Telefonen: utan val avsnitten som
 * rader med en rad förklaring och «›»; med val bara avsnittet (sidhuvudets «‹» går tillbaka till raderna).
 */
export function SectionPage({ items, active, chosen, label, children, testId, after, hrefFor, back }: { items: readonly SectionPageItem[];
  active: string; chosen: boolean; label: string; children: ReactNode; testId?: string | undefined; after?: ReactNode;
  /** Steg F8: adressen till ett avsnitt när sidan har fler val i adressen (arbetsytans `?del=…`); förval `?avsnitt=…`. */
  hrefFor?: ((id: string) => string) | undefined;
  /** Steg F8: telefonens väg tillbaka till raderna när sidan inte har ett eget sidhuvud med «‹» (arbetsytans Inställningar). */
  back?: { href: string; label: string } | undefined }) {
  const href = hrefFor ?? ((id: string) => `?avsnitt=${encodeURIComponent(id)}`);
  return <div className={styles.sectionPage} data-chosen={chosen} data-testid={testId}>
    <div className={styles.sectionPageMenu}>
      <SectionMenu label={label} active={active} items={items.map(item => ({ id: item.id, href: href(item.id),
        label: <span className={styles.sectionPageLabel}><span>{item.label}</span>{item.help && <small>{item.help}</small>}</span> }))} />
      {after}
    </div>
    <div className={styles.sectionPageBody} data-testid="section-body">
      {back && chosen && <Link className={styles.sectionPageBack} href={back.href}><span aria-hidden="true">‹ </span>{back.label}</Link>}
      {children}
    </div>
  </div>;
}

/**
 * Steg F8 (docs/form.md, skal 2): raden överst i ett arbetsläge som fyller fönstret (speakern, Läs ut enheter) – på den grå ramen
 * «‹ tävlingen» tillbaka till arbetsytan, funktionens namn och till höger läget (t.ex. «uppdaterad»). Ersätter det publika sidhuvudet.
 */
export function WorkHead({ backHref, backName, backLabel, title, titleIsHeading = false, nav, backTestId, children }: { backHref: string;
  backName: string; backLabel: string; title?: ReactNode; titleIsHeading?: boolean;
  /** Översynen 2026-11-29 (B5): sidans flikar efter namnet (banläggningens Banläggning, Layout, Utskrift). */
  nav?: ReactNode; backTestId?: string | undefined; children?: ReactNode }) {
  return <header className={styles.workHead} data-work-head>
    <Link className={styles.workBack} href={backHref} aria-label={backLabel} data-testid={backTestId}>
      <span aria-hidden="true">‹</span><span className={styles.workBackName}>{backName}</span></Link>
    {title && (titleIsHeading ? <h1 className={styles.workTitle}>{title}</h1> : <p className={styles.workTitle} aria-hidden="true">{title}</p>)}
    {nav}
    {children && <div className={styles.workState}>{children}</div>}
  </header>;
}

/**
 * Översynen 2026-11-29 (A3, B5, B7): vägen tillbaka överst på en egen sida, «‹ namn» i dämpad Semi Condensed. `phone={false}` döljer
 * den under 641 px, där sidhuvudet redan har «‹» (arrangemangets sidor med tävlingens sidhuvud, kontots undersidor).
 */
export function BackLink({ href, label, ariaLabel, phone = true, testId }: { href: string; label: ReactNode; ariaLabel?: string | undefined;
  phone?: boolean | undefined; testId?: string | undefined }) {
  return <Link className={styles.backLink} href={href} prefetch={false} aria-label={ariaLabel} data-phone={phone ? undefined : "hidden"}
    data-testid={testId}><span aria-hidden="true">‹</span><span>{label}</span></Link>;
}
