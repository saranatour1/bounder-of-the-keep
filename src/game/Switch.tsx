/** A two-state switch with role="switch": Space or Enter toggles it, and its label names it. */
export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className="switch"
        data-on={checked || undefined}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-thumb" />
      </button>
      <span className="field-state" aria-hidden="true">
        {checked ? "On" : "Off"}
      </span>
    </label>
  );
}
