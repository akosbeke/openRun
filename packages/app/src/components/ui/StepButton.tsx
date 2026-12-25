// One step down or up. off: at the limit. Not disabled then, as a pressed button would lose the focus
export function StepButton({
  label,
  sign,
  off,
  onClick,
}: {
  label: string;
  sign: '−' | '+';
  off: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={off}
      onClick={off ? undefined : onClick}
    >
      {sign}
    </button>
  );
}
