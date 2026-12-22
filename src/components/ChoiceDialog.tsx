import { useChoiceStore } from "../store/useChoiceStore";
import { useFocusTrap } from "../hooks/useFocusTrap";

/** A short question with one button per answer (see askChoice). */
export function ChoiceDialog() {
  const pending = useChoiceStore((s) => s.pending);
  const cancel = () => pending?.resolve(null);
  const trapRef = useFocusTrap<HTMLDivElement>(pending !== null, cancel);

  if (!pending) return null;
  const [first, ...rest] = pending.options;

  return (
    <>
      <div className="palette-backdrop choice-backdrop" onClick={cancel} />
      <div
        ref={trapRef}
        className="split-dialog choice-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="choice-title"
        aria-describedby="choice-body"
      >
        <div className="sig-header">
          <span id="choice-title">{pending.title}</span>
        </div>
        <p id="choice-body" className="split-hint">
          {pending.body}
        </p>
        <div className="sig-actions">
          <button type="button" className="sig-cancel" onClick={cancel}>
            Cancel
          </button>
          {rest.map((o) => (
            <button
              key={o.id}
              type="button"
              className="sig-cancel"
              onClick={() => pending.resolve(o.id)}
            >
              {o.label}
            </button>
          ))}
          <button
            type="button"
            className="sig-insert"
            autoFocus={!first.danger}
            onClick={() => pending.resolve(first.id)}
          >
            {first.label}
          </button>
        </div>
      </div>
    </>
  );
}
