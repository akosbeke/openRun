import { tapHaptic } from '../../lib/haptics';

type Choice<T> =
  | { optional?: false; onChange: (value: T) => void }
  // A second tap on the chosen option clears it
  | { optional: true; onChange: (value: T | undefined) => void };

// value: undefined while none is chosen
export function Segmented<T extends string>({
  label,
  options,
  value,
  ...choice
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | undefined;
} & Choice<T>) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => {
            if (option.value !== value) {
              tapHaptic();
              choice.onChange(option.value);
            } else if (choice.optional) {
              tapHaptic();
              choice.onChange(undefined);
            }
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
