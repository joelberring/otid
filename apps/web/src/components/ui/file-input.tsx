"use client";

import { forwardRef, useState, type InputHTMLAttributes } from "react";
import { useLanguage } from "../language-provider";
import styles from "./file-input.module.css";

/**
 * Översynen 2026-11-29 (B5): filväljaren med O-Tids egen knapp och text på sidans språk, i stället för webbläsarens («Choose File»,
 * «No file chosen» på en svensk sida). Det riktiga fältet ligger osynligt över knappen: etiketten (`Field`), tangentbordet,
 * skärmläsaren och testernas `setInputFiles` når det som förut. Filnamnet visas efter valet.
 */
export const FileInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(function FileInput(
  { className, onChange, multiple, ...props }, ref) {
  const english = useLanguage() === "en";
  const [names, setNames] = useState("");
  const choose = multiple ? english ? "Choose files" : "Välj filer" : english ? "Choose file" : "Välj fil";
  return <span className={[styles.file, className].filter(Boolean).join(" ")} data-disabled={props.disabled || undefined}>
    <input ref={ref} type="file" multiple={multiple} {...props} onChange={event => {
      setNames([...(event.currentTarget.files ?? [])].map(file => file.name).join(", "));
      onChange?.(event);
    }} />
    <span className={styles.button} aria-hidden="true">{choose}</span>
    <span className={styles.name} aria-hidden="true">{names || (english ? "No file chosen" : "Ingen fil vald")}</span>
  </span>;
});
