// A keyboard key drawn as a small label.
export default function KeyPill({ label }) {
  if (!label) return null;
  return <span className="rounded-sm border border-white/40 px-1 text-[0.7rem] text-white">{label}</span>;
}
