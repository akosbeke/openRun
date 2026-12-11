export function StatBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="num-m">{value}</span>
    </div>
  );
}
