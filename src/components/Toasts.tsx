import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CircleCheck, CircleX } from "lucide-react";
import { useEffect } from "react";
import { useStore } from "@/store/useStore";

const ICON = {
  ok: <CircleCheck size={16} className="text-sage shrink-0" />,
  warn: <AlertTriangle size={16} className="text-amber shrink-0" />,
  bad: <CircleX size={16} className="text-brick shrink-0" />,
};

function Row({ id, kind, message }: { id: string; kind: "ok" | "warn" | "bad"; message: string }) {
  const dismiss = useStore((s) => s.dismissToast);
  useEffect(() => {
    const t = setTimeout(() => dismiss(id), 3200);
    return () => clearTimeout(t);
  }, [id, dismiss]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.22 }}
      className="fig px-4 py-3 flex items-center gap-3 min-w-[280px]"
      role="status"
    >
      {ICON[kind]}
      <span className="text-[0.8125rem] leading-[1.5] text-vellum">{message}</span>
    </motion.div>
  );
}

export default function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="fixed bottom-6 right-6 z-[60] flex flex-col gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <Row key={t.id} {...t} />
        ))}
      </AnimatePresence>
    </div>
  );
}
