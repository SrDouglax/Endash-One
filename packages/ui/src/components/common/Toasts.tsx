import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { SNAP } from "../../motion/presets";
import { useI18n, useMotionSnapshot, useRuntime, useThemeSnapshot, useView } from "../../runtime/context";

const RISE = { type: "spring", stiffness: 460, damping: 22, mass: 0.8 } as const;

export function Toasts() {
  const toasts = useView((state) => state.toasts);
  const { view } = useRuntime();
  const { t } = useI18n();
  const { tokens } = useThemeSnapshot();
  const { reduced } = useMotionSnapshot();
  return (
    <div className="ed-toasts" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout="position"
            className="ed-toast"
            data-tone={toast.tone}
            role={toast.tone === "danger" ? "alert" : undefined}
            initial={{ opacity: 0, y: reduced ? 0 : 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduced ? 0 : 6, transition: { duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeIn } }}
            transition={{ opacity: { duration: 0.12, ease: tokens.motion.easeOut }, default: reduced ? { duration: 0 } : RISE, layout: SNAP }}
          >
            <span className="ed-toast__text">{toast.text}</span>
            <button type="button" className="ed-toast__close" aria-label={t("toast.dismiss")} onClick={() => view.dismissToast(toast.id)}>
              <X aria-hidden="true" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
