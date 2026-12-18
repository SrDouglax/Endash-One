import { isUsable } from "../../data/ProviderSource";
import { ArrowLeft } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import type { OnboardingStep } from "../../data/OnboardingProgress";
import { EASE_IN, EASE_IN_OUT, EASE_OUT, SETTLE, rise } from "../../motion/presets";
import { useI18n, useOnboarding, useProviders, useRuntime } from "../../runtime/context";
import { BrandLogo } from "../brand/BrandLogo";
import { Button } from "../common/Button";
import { ImportStep, ModelStep, PermissionsStep, PrivacyStep, ProvidersStep, WelcomeStep } from "./OnboardingSteps";
import { ErrorBoundary } from "../common/ErrorBoundary";

type Commit = () => Promise<boolean>;

const CommitContext = createContext<(commit: Commit | null) => void>(() => undefined);

export function useStepCommit(commit: Commit): void {
  const register = useContext(CommitContext);
  const latest = useRef(commit);
  useLayoutEffect(() => {
    latest.current = commit;
  });
  useEffect(() => {
    register(() => latest.current());
    return () => register(null);
  }, [register]);
}

const STEPS: Readonly<Record<OnboardingStep, () => JSX.Element>> = {
  welcome: WelcomeStep,
  providers: ProvidersStep,
  model: ModelStep,
  permissions: PermissionsStep,
  import: ImportStep,
  privacy: PrivacyStep,
};

const SECTION: Variants = {
  hidden: {},
  shown: (sign: number) => ({ transition: sign === 0 ? {} : { staggerChildren: 0.06, delayChildren: 0.04 } }),
  gone: (sign: number) => ({ opacity: 0, x: -28 * (sign || 1), transition: { duration: 0.18, ease: EASE_IN } }),
};

const TITLE: Variants = {
  hidden: (sign: number) => (sign === 0 ? { opacity: 0, y: 14 } : { opacity: 0, x: 40 * sign }),
  shown: (sign: number) => ({ opacity: 1, x: 0, y: 0, transition: { duration: 0.42, ease: EASE_OUT, delay: sign === 0 ? INTRO.title : 0 } }),
};

export const INTRO = { mark: 0.1, cut: 0.22, title: 0.56, content: 0.66, footer: 0.76 } as const;

const LOGO: Variants = {
  hidden: { opacity: 0, scale: 0.6 },
  shown: (sign: number) => {
    const delay = sign === 0 ? INTRO.mark : 0;
    return { opacity: 1, scale: 1, transition: { ...SETTLE, delay, opacity: { duration: 0.02, delay } } };
  },
};

const FINISH: Variants = {
  finish: { opacity: 0, transition: { duration: 0.32, ease: EASE_IN_OUT, delay: 0.2 } },
};

const FRAME: Variants = {
  finish: { opacity: 0, y: -16, scale: 0.98, transition: { duration: 0.2, ease: EASE_IN_OUT } },
};

const DirectionContext = createContext(0);

export function useStepDirection(): number {
  return useContext(DirectionContext);
}

function keepTail(text: string): string {
  const cut = text.lastIndexOf(". ", text.length - 2);
  if (cut < 0) return text;
  const tail = text.slice(cut + 2);
  return tail.length > 32 ? text : `${text.slice(0, cut + 2)}${tail.replace(/ /g, "\u00a0")}`;
}

export function Onboarding() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const step = useOnboarding((state) => state.step);
  const direction = useOnboarding((state) => state.direction);
  const ready = useProviders((state) => state.providers.some((entry) => isUsable(entry.health)));
  const commitRef = useRef<Commit | null>(null);
  const [busy, setBusy] = useState(false);
  const steps = runtime.onboarding.steps;
  const index = Math.max(0, steps.indexOf(step));
  const last = index === steps.length - 1;
  const blocked = step === "providers" && !ready;
  const Step = STEPS[step];
  const register = useCallback((commit: Commit | null) => {
    commitRef.current = commit;
  }, []);
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);
  const sign = first.current ? 0 : direction;
  const [intro] = useState(() => step === "welcome");
  const bodyRef = useRef<HTMLDivElement>(null);
  const anchor = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    body.style.marginTop = "";
    body.style.marginTop = getComputedStyle(body).marginTop;
  }, []);
  useLayoutEffect(() => anchor(), [anchor]);
  useEffect(() => {
    let frame = 0;
    const settle = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(anchor);
      });
    };
    window.addEventListener("resize", settle);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", settle);
    };
  }, [anchor]);

  const proceed = async () => {
    if (busy) return;
    setBusy(true);
    const ok = commitRef.current ? await commitRef.current() : true;
    setBusy(false);
    if (ok) runtime.onboarding.next();
  };

  return (
    <motion.div className="ed-onboarding" variants={FINISH} exit="finish">
      <motion.div className="ed-onboarding__frame" variants={FRAME} exit="finish">
        <div className="ed-onboarding__top">
          <span className="ed-onboarding__fade" aria-hidden="true" />
          <p className="ed-visually-hidden" aria-live="polite">
            {t("onboarding.progress", { step: index + 1, total: steps.length })}, {t(`onboarding.${step}.title`)}
          </p>
        </div>
        <div ref={bodyRef} className="ed-onboarding__body">
          <AnimatePresence mode="wait" custom={sign}>
            <motion.section
              key={step}
              className="ed-onboarding__step"
              custom={sign}
              variants={SECTION}
              initial="hidden"
              animate="shown"
              exit="gone"
              aria-labelledby="ed-onboarding-title"
            >
              <DirectionContext.Provider value={sign}>
                <Anchor onMount={anchor} />
                <StepHeading step={step} />
                <CommitContext.Provider value={register}>
                  <ErrorBoundary scope="step" resetKey={step}>
                    <Step />
                  </ErrorBoundary>
                </CommitContext.Provider>
              </DirectionContext.Provider>
            </motion.section>
          </AnimatePresence>
        </div>
        <footer className="ed-onboarding__footer" data-floor="" data-intro={intro || undefined}>
          <span className="ed-onboarding__veil" aria-hidden="true" />
          <span className="ed-onboarding__cut" aria-hidden="true" />
          <Button tone="ghost" icon={ArrowLeft} className="ed-onboarding__back" hidden={index === 0} onClick={() => runtime.onboarding.back()}>
            {t("onboarding.back")}
          </Button>
          {blocked ? <p className="ed-onboarding__hint">{t("onboarding.providers.needOne")}</p> : null}
          <div className="ed-onboarding__actions">
            {last ? null : (
              <Button tone="ghost" disabled={busy} onClick={() => runtime.onboarding.next()}>
                {t("onboarding.skip")}
              </Button>
            )}
            <Button tone="primary" busy={busy} disabled={blocked} onClick={() => void proceed()}>
              {last ? t("onboarding.finish") : t("onboarding.continue")}
            </Button>
          </div>
        </footer>
      </motion.div>
    </motion.div>
  );
}

function Anchor({ onMount }: { readonly onMount: () => void }) {
  useLayoutEffect(() => onMount(), [onMount]);
  return null;
}

function StepHeading({ step }: { readonly step: OnboardingStep }) {
  const { t } = useI18n();
  const sign = useStepDirection();
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <header className="ed-onboarding__head">
      {step === "welcome" ? (
        <motion.div className="ed-onboarding__mark" custom={sign} variants={LOGO}>
          <BrandLogo className="ed-onboarding__logo" size={64} breathe intro={sign === 0 ? INTRO.cut : 0.3} />
        </motion.div>
      ) : null}
      <motion.h2 id="ed-onboarding-title" ref={ref} tabIndex={-1} className="ed-onboarding__title" custom={sign} variants={TITLE}>
        {t(`onboarding.${step}.title`)}
      </motion.h2>
      {step === "welcome" ? null : (
        <motion.p className="ed-onboarding__lead" variants={rise}>
          {keepTail(t(`onboarding.${step}.lead`))}
        </motion.p>
      )}
    </header>
  );
}
