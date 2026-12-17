"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { useTranslations } from "next-intl";
import { PersianThreshold } from "./persian-threshold";

export type AuthVariant = "signin" | "signup";

type AuthTransitionValue = {
  readonly celebrate: () => Promise<void>;
};

const AuthTransitionContext = createContext<AuthTransitionValue>({
  celebrate: async () => undefined
});

export function useAuthTransition(): AuthTransitionValue {
  return useContext(AuthTransitionContext);
}

/**
 * Shared authentication shell: a Persianate architectural threshold beside a
 * calm, immediately usable form. The entrance is CSS-driven; JavaScript only
 * enhances the confirmed-success phase and never participates in auth.
 */
export function AuthExperience({
  variant,
  children
}: {
  variant: AuthVariant;
  children: ReactNode;
}) {
  const tAuth = useTranslations("auth");
  const tNav = useTranslations("nav");
  const [phase, setPhase] = useState<"arrival" | "granted">("arrival");
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    try {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      const update = () => {
        reducedMotionRef.current = query.matches;
      };
      update();
      if (typeof query.addEventListener === "function") {
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
      }
      query.addListener(update);
      return () => query.removeListener(update);
    } catch {
      // The entrance is decorative; missing media-query support must not break auth.
      reducedMotionRef.current = true;
    }
  }, []);

  const celebrate = useCallback((): Promise<void> => {
    setPhase("granted");
    let reduced = reducedMotionRef.current;
    try {
      reduced =
        reduced ||
        (typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch {
      // Presentation failure must never delay or block navigation.
      reduced = true;
    }
    if (reduced) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let settled = false;
      let timer = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) window.clearTimeout(timer);
        resolve();
      };
      try {
        timer = window.setTimeout(finish, 520);
      } catch {
        finish();
      }
    });
  }, []);

  const transition = useMemo(() => ({ celebrate }), [celebrate]);

  return (
    <AuthTransitionContext.Provider value={transition}>
      <main
        className="rf-auth-experience"
        data-auth-phase={phase}
        data-auth-variant={variant}
        data-testid="auth-experience"
      >
        <div aria-hidden="true" className="rf-auth-ambient">
          <span className="rf-auth-ambient-glow rf-auth-ambient-glow--turquoise" />
          <span className="rf-auth-ambient-glow rf-auth-ambient-glow--lapis" />
          <span className="rf-auth-ambient-glow rf-auth-ambient-glow--warm" />
        </div>

        <div className="rf-auth-layout">
          <div className="rf-auth-stage">
            <div className="rf-auth-stage-svg">
              <PersianThreshold variant={variant} />
            </div>
            <div className="rf-auth-brand-lockup">
              <span aria-hidden="true" className="rf-auth-brand-mark">
                ✦
              </span>
              <p className="rf-auth-brand">{tNav("brand")}</p>
              <p className="rf-auth-tagline">
                {tAuth(variant === "signin" ? "signInTagline" : "signUpTagline")}
              </p>
            </div>
          </div>

          <div className="rf-auth-panel">
            <div className="rf-auth-panel-inner">{children}</div>
            <div aria-hidden="true" className="rf-auth-panel-ornament">
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>

        <div aria-hidden="true" className="rf-auth-success-veil">
          <span className="rf-auth-success-beam" />
        </div>
      </main>
    </AuthTransitionContext.Provider>
  );
}
