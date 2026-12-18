import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useI18n, useRuntime, useThemeSnapshot, useView } from "../../runtime/context";

export function Toasts() {
  const toasts = useView((state) => state.toasts);
  const { view } = useRuntime();
  const { t } = useI18n();
  const { tokens } = useThemeSnapshot();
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
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, transition: { duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeIn } }}
            transition={{ duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut }}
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
