import { useView } from "../../runtime/context";

export function LiveRegion() {
  const announcement = useView((state) => state.announcement);
  return (
    <div className="ed-visually-hidden" role="status" aria-live="polite" aria-atomic="true">
      {announcement ? <span key={announcement.id}>{announcement.text}</span> : null}
    </div>
  );
}
