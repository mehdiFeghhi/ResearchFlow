"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

/**
 * Shared password control with a localized, keyboard-reachable visibility
 * toggle. It changes only the input presentation; the form and server remain
 * the security boundary.
 */
export function PasswordField({
  id,
  name,
  label,
  placeholder,
  value,
  onChange,
  autoComplete,
  minLength,
  describedBy,
  invalid,
  labelAccessory
}: {
  id: string;
  name: string;
  label: string;
  placeholder?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  minLength?: number | undefined;
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  labelAccessory?: ReactNode;
}) {
  const t = useTranslations("auth");
  const [visible, setVisible] = useState(false);

  return (
    <div className="rf-auth-field">
      <div className="rf-auth-label-row">
        <label className="rf-auth-label" htmlFor={id}>
          {label}
        </label>
        {labelAccessory}
      </div>
      <div className="rf-auth-input-wrap">
        <input
          aria-describedby={describedBy}
          aria-invalid={invalid ? true : undefined}
          autoComplete={autoComplete}
          className="rf-auth-input rf-auth-input--password"
          dir="ltr"
          id={id}
          minLength={minLength}
          name={name}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          required
          type={visible ? "text" : "password"}
          value={value}
        />
        <button
          aria-label={visible ? t("hidePassword") : t("showPassword")}
          aria-pressed={visible}
          className="rf-auth-password-toggle"
          onClick={() => setVisible((current) => !current)}
          type="button"
        >
          {visible ? (
            <svg aria-hidden="true" fill="none" height="18" viewBox="0 0 24 24" width="18">
              <path
                d="M3 3l18 18M10.6 10.7a2 2 0 002.7 2.7M9.9 5.2A10.6 10.6 0 0112 5c5 0 8.5 4.2 9.5 7-.4 1.1-1.2 2.5-2.4 3.8M6.2 6.7C4.4 8 3 9.8 2.5 12c1 2.8 4.5 7 9.5 7 1.2 0 2.4-.2 3.5-.7"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.6"
              />
            </svg>
          ) : (
            <svg aria-hidden="true" fill="none" height="18" viewBox="0 0 24 24" width="18">
              <path
                d="M2.5 12C3.5 9.2 7 5 12 5s8.5 4.2 9.5 7c-1 2.8-4.5 7-9.5 7s-8.5-4.2-9.5-7z"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.6"
              />
              <circle cx="12" cy="12" r="2.6" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}
