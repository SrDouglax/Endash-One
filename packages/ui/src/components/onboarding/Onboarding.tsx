import { ArrowLeft } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import type { OnboardingStep } from "../../data/OnboardingProgress";
import { useI18n, useOnboarding, useProviders, useRuntime, useThemeSnapshot } from "../../runtime/context";
import { BrandLogo } from "../brand/BrandLogo";
import { Button } from "../common/Button";
import { ImportStep, ModelStep, PermissionsStep, PrivacyStep, ProvidersStep, WelcomeStep } from "./OnboardingSteps";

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

const SLOT = 28;

export function Onboarding() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const { tokens } = useThemeSnapshot();
  const step = useOnboarding((state) => state.step);
  const direction = useOnboarding((state) => state.direction);
  const ready = useProviders((state) => state.providers.some((entry) => entry.health === "ready"));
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
  const seconds = tokens.motion.durationComponent / 1000;

  const proceed = async () => {
    if (busy) return;
    setBusy(true);
    const ok = commitRef.current ? await commitRef.current() : true;
    setBusy(false);
    if (ok) runtime.onboarding.next();
  };

  return (
    <div className="ed-onboarding">
      <div className="ed-onboarding__frame">
        <div className="ed-onboarding__top">
          <ol className="ed-onboarding__rail" aria-label={t("onboarding.progress", { step: index + 1, total: steps.length })}>
            {steps.map((entry, position) => (
              <li key={entry} className="ed-onboarding__slot" aria-current={position === index ? "step" : undefined}>
                <span className="ed-visually-hidden">{t(`onboarding.${entry}.title`)}</span>
              </li>
            ))}
            <motion.span
              className="ed-onboarding__dash"
              aria-hidden="true"
              initial={false}
              animate={{ x: index * SLOT, scaleX: [1, 1.7, 1] }}
              transition={{ x: { type: "spring", stiffness: 420, damping: 34 }, scaleX: { duration: seconds * 1.4, ease: "easeInOut" } }}
            />
          </ol>
          <Button size="sm" tone="ghost" onClick={() => runtime.onboarding.later()}>
            {t("onboarding.later")}
          </Button>
        </div>
        <div className="ed-onboarding__body">
          <AnimatePresence mode="wait" custom={direction} initial={false}>
            <motion.section
              key={step}
              className="ed-onboarding__step"
              custom={direction}
              variants={{
                enter: (sign: number) => ({ opacity: 0, x: 24 * sign }),
                center: { opacity: 1, x: 0 },
                exit: (sign: number) => ({ opacity: 0, x: -24 * sign }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: seconds, ease: tokens.motion.easeOut }}
              aria-labelledby="ed-onboarding-title"
            >
              <StepHeading step={step} />
              <CommitContext.Provider value={register}>
                <Step />
              </CommitContext.Provider>
            </motion.section>
          </AnimatePresence>
        </div>
        <footer className="ed-onboarding__footer">
          <Button tone="ghost" icon={ArrowLeft} className="ed-onboarding__back" hidden={index === 0} onClick={() => runtime.onboarding.back()}>
            {t("onboarding.back")}
          </Button>
          {blocked ? <p className="ed-onboarding__hint">{t("onboarding.providers.needOne")}</p> : null}
          <div className="ed-onboarding__actions">
            <Button tone="ghost" disabled={busy} onClick={() => runtime.onboarding.next()}>
              {t("onboarding.skip")}
            </Button>
            <Button tone="primary" busy={busy} disabled={blocked} onClick={() => void proceed()}>
              {last ? t("onboarding.finish") : t("onboarding.continue")}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}

function StepHeading({ step }: { readonly step: OnboardingStep }) {
  const { t } = useI18n();
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <header className="ed-onboarding__head">
      {step === "welcome" ? <BrandLogo className="ed-onboarding__logo" size={64} breathe /> : null}
      <h2 id="ed-onboarding-title" ref={ref} tabIndex={-1} className="ed-onboarding__title">
        {t(`onboarding.${step}.title`)}
      </h2>
      <p className="ed-onboarding__lead">{t(`onboarding.${step}.lead`)}</p>
    </header>
  );
}
