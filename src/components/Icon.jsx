// Line icons in the current text colour. Paths from Lucide (ISC licence).
const PATHS = {
  close: 'M18 6 6 18M6 6l12 12',
};

export default function Icon({ name, size = 20 }) {
  return (
    <svg
      className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
