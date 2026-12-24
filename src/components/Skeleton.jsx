// Gray shapes in the place of what is still loading. With the class of the real
// list it gets the same columns, so nothing jumps when the content comes.
export default function Skeleton({ className = '', count = 1, height }) {
  return (
    <div className={`skeleton ${className}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => <i key={i} style={{ height }} />)}
    </div>
  );
}
